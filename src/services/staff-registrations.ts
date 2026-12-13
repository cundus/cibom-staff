import { and, eq, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { staffRegistrations, users, type StaffRegistration } from "@/db/schema";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { DEFAULT_INITIAL_PASSWORD, hashPassword } from "@/lib/password";
import { canManageUserRole, type Role } from "@/lib/permissions";
import {
  staffRegistrationApproveSchema,
  staffRegistrationCreateSchema,
} from "@/lib/validation";
import { findUserByIdentifiers } from "@/queries/users";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
} from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";
import type { StaffActor } from "./staff";

type StaffRegistrationCreateInput = z.infer<
  typeof staffRegistrationCreateSchema
>;
type StaffRegistrationApproveInput = z.infer<
  typeof staffRegistrationApproveSchema
>;

/** Role yang boleh memproses antrian pendaftaran staff. */
const REGISTRATION_MANAGER_ROLES: readonly Role[] = [
  "ADMIN",
  "OWNER",
  "DEVELOPER",
];

function serializeRegistration(row: StaffRegistration) {
  return {
    ...row,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Pesan konflik per field saat email/nomor HP sudah dipakai. */
function duplicateConflict(field: "email" | "phone") {
  return field === "email"
    ? new ServiceError("Email sudah terdaftar.", 409, {
        email: "Email sudah terdaftar.",
      })
    : new ServiceError("Nomor HP sudah terdaftar.", 409, {
        phone: "Nomor HP sudah terdaftar.",
      });
}

/**
 * Simpan pendaftaran karyawan dari form publik. Email & nomor HP dinormalisasi
 * lebih dulu dan ditolak bila sudah menjadi akun atau masih menunggu verifikasi
 * pada pendaftaran lain.
 */
export async function submitStaffRegistration(
  input: StaffRegistrationCreateInput,
) {
  const name = input.name.trim();
  const email = normalizeEmail(input.email);
  const phone = normalizePhone(input.phone);
  if (!phone) {
    throw new ServiceError("Nomor HP tidak valid.", 400, {
      phone: "Gunakan nomor HP Indonesia yang valid, mis. 081234567890.",
    });
  }

  const identifierMatch = or(
    eq(sql`lower(${users.email})`, email),
    eq(users.phone, phone),
  );
  const [existingUser] = await db
    .select({ email: users.email, phone: users.phone })
    .from(users)
    .where(identifierMatch)
    .limit(1);
  if (existingUser) {
    if (existingUser.email && normalizeEmail(existingUser.email) === email) {
      throw duplicateConflict("email");
    }
    if (existingUser.phone === phone) {
      throw duplicateConflict("phone");
    }
  }

  const pendingMatch = and(
    eq(staffRegistrations.status, "PENDING"),
    or(
      eq(sql`lower(${staffRegistrations.email})`, email),
      eq(staffRegistrations.phone, phone),
    ),
  );
  const [existingRegistration] = await db
    .select({
      email: staffRegistrations.email,
      phone: staffRegistrations.phone,
    })
    .from(staffRegistrations)
    .where(pendingMatch)
    .limit(1);
  if (existingRegistration) {
    if (normalizeEmail(existingRegistration.email) === email) {
      throw duplicateConflict("email");
    }
    if (existingRegistration.phone === phone) {
      throw duplicateConflict("phone");
    }
  }

  const [registration] = await onUniqueViolation(
    () =>
      db
        .insert(staffRegistrations)
        .values({ name, email, phone })
        .returning({
          id: staffRegistrations.id,
          name: staffRegistrations.name,
          email: staffRegistrations.email,
          phone: staffRegistrations.phone,
          status: staffRegistrations.status,
          createdAt: staffRegistrations.createdAt,
        }),
    () =>
      new ServiceError(
        "Pendaftaran dengan email atau nomor HP ini sudah menunggu verifikasi.",
        409,
      ),
  );

  return { ...registration, createdAt: registration.createdAt.toISOString() };
}

/**
 * Verifikasi pendaftaran: buat akun staff dengan password awal 123456 dan
 * tandai wajib ganti password pada login pertama. Role baru harus boleh
 * dikelola aktor agar Admin tidak bisa membuat akun Owner.
 */
export async function approveStaffRegistration(
  registrationId: string,
  input: StaffRegistrationApproveInput,
  actor: StaffActor,
) {
  if (
    !REGISTRATION_MANAGER_ROLES.includes(actor.role) ||
    !canManageUserRole(actor.role, input.role, actor.permissions)
  ) {
    throw new ServiceError(
      "Anda tidak memiliki izin untuk memverifikasi pendaftaran ini.",
      403,
    );
  }

  const username = input.username.trim().toLowerCase();
  const passwordHash = await hashPassword(DEFAULT_INITIAL_PASSWORD);

  return db.transaction(async (tx) => {
    const [registration] = await tx
      .select()
      .from(staffRegistrations)
      .where(eq(staffRegistrations.id, registrationId))
      .for("update")
      .limit(1);
    if (!registration) {
      throw new ServiceError("Pendaftaran tidak ditemukan.", 404);
    }
    if (registration.status !== "PENDING") {
      throw new ServiceError("Pendaftaran ini sudah diproses.", 409);
    }

    const conflict = await findUserByIdentifiers({
      username,
      email: registration.email,
      phone: registration.phone,
    });
    if (conflict) {
      const field =
        conflict.username.toLowerCase() === username
          ? "username"
          : conflict.email &&
              normalizeEmail(conflict.email) === registration.email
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

    const [staff] = await onUniqueViolation(
      () =>
        tx
          .insert(users)
          .values({
            name: registration.name,
            username,
            email: registration.email,
            phone: registration.phone,
            passwordHash,
            role: input.role,
            isActive: true,
            mustChangePassword: true,
          })
          .returning({
            id: users.id,
            name: users.name,
            username: users.username,
            email: users.email,
            phone: users.phone,
            isActive: users.isActive,
            mustChangePassword: users.mustChangePassword,
            role: users.role,
            createdAt: users.createdAt,
          }),
      () =>
        new ServiceError(
          "Username, email, atau nomor HP sudah digunakan.",
          409,
        ),
    );

    const reviewedAt = new Date();
    const [approved] = await tx
      .update(staffRegistrations)
      .set({
        status: "APPROVED",
        assignedRole: input.role,
        createdUserId: staff.id,
        reviewedById: actor.id,
        reviewedAt,
        updatedAt: reviewedAt,
      })
      .where(eq(staffRegistrations.id, registrationId))
      .returning();

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.STAFF_REGISTRATION_APPROVE,
        entityType: AUDIT_ENTITY_TYPES.STAFF_REGISTRATION,
        entityId: registrationId,
        reason: "Verifikasi pendaftaran staff",
        before: {
          status: registration.status,
          name: registration.name,
          email: registration.email,
          phone: registration.phone,
        },
        after: {
          status: approved.status,
          name: registration.name,
          email: registration.email,
          phone: registration.phone,
          username: staff.username,
          role: staff.role,
          createdUserId: staff.id,
        },
      },
      tx,
    );

    return {
      registration: serializeRegistration(approved),
      staff: { ...staff, createdAt: staff.createdAt.toISOString() },
    };
  });
}

/** Tolak pendaftaran dengan alasan; pendaftar dapat mendaftar ulang bila perlu. */
export async function rejectStaffRegistration(
  registrationId: string,
  reason: string,
  actor: StaffActor,
) {
  if (!REGISTRATION_MANAGER_ROLES.includes(actor.role)) {
    throw new ServiceError(
      "Anda tidak memiliki izin untuk menolak pendaftaran ini.",
      403,
    );
  }

  return db.transaction(async (tx) => {
    const [registration] = await tx
      .select()
      .from(staffRegistrations)
      .where(eq(staffRegistrations.id, registrationId))
      .for("update")
      .limit(1);
    if (!registration) {
      throw new ServiceError("Pendaftaran tidak ditemukan.", 404);
    }
    if (registration.status !== "PENDING") {
      throw new ServiceError("Pendaftaran ini sudah diproses.", 409);
    }

    const reviewedAt = new Date();
    const [rejected] = await tx
      .update(staffRegistrations)
      .set({
        status: "REJECTED",
        reviewedById: actor.id,
        reviewedAt,
        rejectionReason: reason.trim(),
        updatedAt: reviewedAt,
      })
      .where(eq(staffRegistrations.id, registrationId))
      .returning();

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.STAFF_REGISTRATION_REJECT,
        entityType: AUDIT_ENTITY_TYPES.STAFF_REGISTRATION,
        entityId: registrationId,
        reason: "Tolak pendaftaran staff",
        before: {
          status: registration.status,
          name: registration.name,
          email: registration.email,
          phone: registration.phone,
        },
        after: {
          status: rejected.status,
          rejectionReason: rejected.rejectionReason,
        },
      },
      tx,
    );

    return serializeRegistration(rejected);
  });
}
