import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { hashPassword } from "@/lib/password";
import type { staffCreateSchema, staffUpdateSchema } from "@/lib/validation";
import { hasOpenShift } from "@/queries/shifts";
import { findUserByIdentifiers, getUserRole } from "@/queries/users";
import { onUniqueViolation, ServiceError } from "./errors";

type StaffCreateInput = z.infer<typeof staffCreateSchema>;
type StaffUpdateInput = z.infer<typeof staffUpdateSchema>;

const staffColumns = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  phone: users.phone,
  isActive: users.isActive,
  createdAt: users.createdAt,
};

const duplicateAccount = () =>
  new ServiceError("Username, email, atau nomor HP sudah digunakan.", 409);

/** Normalisasi username/email/HP. Nomor HP yang tidak valid ditolak. */
function normalizeIdentity(input: { username: string; email?: string; phone?: string }) {
  const phone = input.phone ? normalizePhone(input.phone) : null;
  if (input.phone && !phone) {
    throw new ServiceError("Nomor HP tidak valid.", 400, {
      phone: "Gunakan nomor HP Indonesia yang valid, mis. 081234567890.",
    });
  }
  return {
    username: input.username.toLowerCase(),
    email: input.email ? normalizeEmail(input.email) : null,
    phone,
  };
}

/** Tolak bila username/email/HP sudah dipakai akun lain, dengan pesan per field. */
async function assertIdentityAvailable(
  identity: ReturnType<typeof normalizeIdentity>,
  excludeId?: string,
) {
  const conflict = await findUserByIdentifiers(identity, excludeId);
  if (!conflict) return;

  const field =
    conflict.username.toLowerCase() === identity.username
      ? "username"
      : identity.email && conflict.email?.toLowerCase() === identity.email
        ? "email"
        : "phone";
  const messages = {
    username: "Username sudah dipakai.",
    email: "Email sudah dipakai.",
    phone: "Nomor HP sudah dipakai.",
  };
  throw new ServiceError("Data akun sudah digunakan.", 409, {
    [field]: messages[field],
  });
}

export async function createStaff(input: StaffCreateInput) {
  const identity = normalizeIdentity(input);
  await assertIdentityAvailable(identity);

  const [staff] = await onUniqueViolation(
    async () =>
      db
        .insert(users)
        .values({
          name: input.name,
          ...identity,
          passwordHash: await hashPassword(input.password),
          role: "STAFF",
        })
        .returning(staffColumns),
    duplicateAccount,
  );
  return { ...staff, createdAt: staff.createdAt.toISOString() };
}

/** Ubah akun staff. Staff dengan shift berjalan tidak boleh dinonaktifkan. */
export async function updateStaff(id: string, input: StaffUpdateInput) {
  const identity = normalizeIdentity(input);

  const target = await getUserRole(id);
  if (!target || target.role !== "STAFF") {
    throw new ServiceError("Akun staff tidak ditemukan.", 404);
  }
  if (!input.isActive && (await hasOpenShift({ staffId: id }))) {
    throw new ServiceError(
      "Staff masih memiliki shift berjalan. Minta staff menutup shift dulu sebelum akun dinonaktifkan.",
      409,
    );
  }
  await assertIdentityAvailable(identity, id);

  const [staff] = await onUniqueViolation(
    async () =>
      db
        .update(users)
        .set({
          name: input.name,
          ...identity,
          isActive: input.isActive,
          updatedAt: new Date(),
          ...(input.password
            ? { passwordHash: await hashPassword(input.password) }
            : {}),
          // Ganti password atau nonaktifkan akun = semua sesi lama dibatalkan.
          ...(input.password || !input.isActive
            ? { sessionVersion: sql`${users.sessionVersion} + 1` }
            : {}),
        })
        .where(eq(users.id, id))
        .returning(staffColumns),
    duplicateAccount,
  );
  return { ...staff, createdAt: staff.createdAt.toISOString() };
}

/**
 * Keluarkan staff dari semua perangkat dengan menaikkan `session_version`.
 * Bisa dipakai kapan saja, termasuk saat staff masih punya shift berjalan.
 */
export async function revokeStaffSessions(id: string) {
  const target = await getUserRole(id);
  if (!target || target.role !== "STAFF") {
    throw new ServiceError("Akun staff tidak ditemukan.", 404);
  }
  await db
    .update(users)
    .set({ sessionVersion: sql`${users.sessionVersion} + 1`, updatedAt: new Date() })
    .where(eq(users.id, id));
}
