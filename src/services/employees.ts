import { and, eq, notExists } from "drizzle-orm";
import { db } from "@/db";
import { employees, users } from "@/db/schema";
import {
  accountMatchFields,
  isFullAccountMatch,
  type EmployeeSubmitInput,
} from "@/lib/employees";
import { deleteProofObject, uploadProofImage } from "@/lib/storage";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

const NIK_UNIQUE = "employees_nik_unique";
const USER_UNIQUE = "employees_user_unique";

function alreadySubmitted() {
  return new ServiceError(
    "Data dengan NIK ini sudah pernah dikirim. Kalau ada yang salah, hubungi owner.",
    409,
    { nik: "NIK ini sudah pernah dikirim" },
  );
}

/** Akun aktif, belum tertaut, yang nomor HP, email, dan namanya semua sama. */
async function findMatchingAccountId(input: EmployeeSubmitInput) {
  const accounts = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      phone: users.phone,
    })
    .from(users)
    .where(
      and(
        eq(users.isActive, true),
        notExists(
          db
            .select({ id: employees.id })
            .from(employees)
            .where(eq(employees.userId, users.id)),
        ),
      ),
    );
  const person = {
    name: input.fullName,
    email: input.email,
    phone: input.phone,
  };
  return (
    accounts.find((account) =>
      isFullAccountMatch(accountMatchFields(person, account)),
    )?.id ?? null
  );
}

async function removePhoto(photoKey: string) {
  try {
    await deleteProofObject(photoKey);
  } catch (error) {
    console.error("[CIBOM karyawan] foto gagal dihapus", photoKey, error);
  }
}

/**
 * Simpan data dari form publik. Sengaja tidak memberi tahu pengisi apakah
 * akunnya ketemu, karena form ini bisa dibuka siapa saja.
 */
export async function submitEmployee(
  input: EmployeeSubmitInput,
  photo: { buffer: Uint8Array; mimeType: string },
) {
  const [existing] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(eq(employees.nik, input.nik))
    .limit(1);
  if (existing) throw alreadySubmitted();

  const userId = await findMatchingAccountId(input);
  const { key: photoKey } = await uploadProofImage({
    ...photo,
    folder: "employees",
  });

  const insert = (linkedUserId: string | null) =>
    db.insert(employees).values({ ...input, photoKey, userId: linkedUserId });

  try {
    try {
      await insert(userId);
    } catch (error) {
      // Akunnya baru saja tertaut ke data lain; simpan tanpa tautan.
      if (!isUniqueViolation(error, USER_UNIQUE)) throw error;
      await insert(null);
    }
  } catch (error) {
    await removePhoto(photoKey);
    if (isUniqueViolation(error, NIK_UNIQUE)) throw alreadySubmitted();
    throw error;
  }
}

/** Owner menautkan data karyawan ke akun, atau melepasnya (`userId` null). */
export async function linkEmployeeAccount(
  employeeId: string,
  userId: string | null,
  actorId: string,
) {
  try {
    await db.transaction(async (tx) => {
      const [employee] = await tx
        .select({ name: employees.fullName, username: users.username })
        .from(employees)
        .leftJoin(users, eq(users.id, employees.userId))
        .where(eq(employees.id, employeeId))
        .limit(1);
      if (!employee) {
        throw new ServiceError("Data karyawan tidak ditemukan.", 404);
      }
      const [account] = userId
        ? await tx
            .select({ username: users.username })
            .from(users)
            .where(eq(users.id, userId))
            .limit(1)
        : [];
      if (userId && !account) {
        throw new ServiceError("Akun tidak ditemukan.", 404);
      }

      await tx
        .update(employees)
        .set({ userId, updatedAt: new Date() })
        .where(eq(employees.id, employeeId));
      // Admin bisa membaca audit log: jangan catat NIK, rekening, atau alamat.
      await recordAudit(
        {
          actorId,
          action: userId
            ? AUDIT_ACTIONS.EMPLOYEE_LINK
            : AUDIT_ACTIONS.EMPLOYEE_UNLINK,
          entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
          entityId: employeeId,
          reason: userId ? "Tautkan ke akun" : "Lepas tautan akun",
          before: { name: employee.name, username: employee.username },
          after: { name: employee.name, username: account?.username ?? null },
        },
        tx,
      );
    });
  } catch (error) {
    if (isUniqueViolation(error, USER_UNIQUE)) {
      throw new ServiceError("Akun ini sudah ditautkan ke karyawan lain.", 409);
    }
    throw error;
  }
}

/** Hapus data yang salah isi supaya karyawan bisa mengirim ulang. */
export async function deleteEmployee(employeeId: string, actorId: string) {
  const photoKey = await db.transaction(async (tx) => {
    const [employee] = await tx
      .delete(employees)
      .where(eq(employees.id, employeeId))
      .returning({ name: employees.fullName, photoKey: employees.photoKey });
    if (!employee) {
      throw new ServiceError("Data karyawan tidak ditemukan.", 404);
    }
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.EMPLOYEE_DELETE,
        entityType: AUDIT_ENTITY_TYPES.EMPLOYEE,
        entityId: employeeId,
        reason: "Hapus data karyawan",
        before: { name: employee.name },
        after: { deleted: true },
      },
      tx,
    );
    return employee.photoKey;
  });
  await removePhoto(photoKey);
}
