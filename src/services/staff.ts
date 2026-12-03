import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { hashPassword } from "@/lib/password";
import type { staffCreateSchema, staffUpdateSchema } from "@/lib/validation";
import { findUserByIdentifiers } from "@/queries/users";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
} from "./audit";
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

export async function createStaff(input: StaffCreateInput, actorId: string) {
  const identity = normalizeIdentity(input);
  await assertIdentityAvailable(identity);
  const passwordHash = await hashPassword(input.password);

  return db.transaction(async (tx) => {
    const [staff] = await onUniqueViolation(
      () =>
        tx
          .insert(users)
          .values({
            name: input.name,
            ...identity,
            passwordHash,
            role: "STAFF",
          })
          .returning(staffColumns),
      duplicateAccount,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.STAFF_CREATE,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: staff.id,
        reason: "Tambah akun staff",
        before: {},
        after: {
          name: staff.name,
          username: staff.username,
          email: staff.email,
          phone: staff.phone,
          isActive: staff.isActive,
          role: "STAFF",
        },
      },
      tx,
    );

    return { ...staff, createdAt: staff.createdAt.toISOString() };
  });
}

/**
 * Ubah akun staff. Menonaktifkan akun langsung membatalkan sesi, shift tetap
 * terbuka. Password dan hash-nya tidak pernah disimpan ke audit log.
 */
export async function updateStaff(
  id: string,
  input: StaffUpdateInput,
  actorId: string,
) {
  const identity = normalizeIdentity(input);
  await assertIdentityAvailable(identity, id);

  const passwordHash = input.password
    ? await hashPassword(input.password)
    : null;

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: users.name,
        username: users.username,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        sessionVersion: users.sessionVersion,
        role: users.role,
      })
      .from(users)
      .where(eq(users.id, id))
      .for("update")
      .limit(1);
    if (!existing || existing.role !== "STAFF") {
      throw new ServiceError("Akun staff tidak ditemukan.", 404);
    }

    const [staff] = await onUniqueViolation(
      () =>
        tx
          .update(users)
          .set({
            name: input.name,
            ...identity,
            isActive: input.isActive,
            updatedAt: new Date(),
            ...(passwordHash ? { passwordHash } : {}),
            // Ganti password atau nonaktifkan akun = semua sesi lama dibatalkan.
            ...(passwordHash || !input.isActive
              ? { sessionVersion: sql`${users.sessionVersion} + 1` }
              : {}),
          })
          .where(eq(users.id, id))
          .returning(staffColumns),
      duplicateAccount,
    );

    const passwordChanged = Boolean(input.password);
    const sessionVersion =
      passwordChanged || !input.isActive
        ? existing.sessionVersion + 1
        : existing.sessionVersion;

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.STAFF_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: id,
        reason: staffUpdateReason(existing.isActive, input),
        before: {
          name: existing.name,
          username: existing.username,
          email: existing.email,
          phone: existing.phone,
          isActive: existing.isActive,
          sessionVersion: existing.sessionVersion,
          passwordChanged: false,
        },
        after: {
          name: staff.name,
          username: staff.username,
          email: staff.email,
          phone: staff.phone,
          isActive: staff.isActive,
          sessionVersion,
          passwordChanged,
        },
      },
      tx,
    );

    return { ...staff, createdAt: staff.createdAt.toISOString() };
  });
}

function staffUpdateReason(
  wasActive: boolean,
  input: StaffUpdateInput,
) {
  const passwordChanged = Boolean(input.password);
  if (passwordChanged && !input.isActive) {
    return "Reset password & nonaktifkan akun staff";
  }
  if (passwordChanged) return "Reset password & ubah data staff";
  if (!wasActive && input.isActive) return "Aktifkan kembali akun staff";
  if (wasActive && !input.isActive) return "Nonaktifkan akun staff";
  return "Ubah data staff";
}

/**
 * Keluarkan staff dari semua perangkat dengan menaikkan `session_version`.
 * Bisa dipakai kapan saja, termasuk saat staff masih punya shift berjalan.
 */
export async function revokeStaffSessions(id: string, actorId: string) {
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ role: users.role, sessionVersion: users.sessionVersion })
      .from(users)
      .where(eq(users.id, id))
      .for("update")
      .limit(1);
    if (!target || target.role !== "STAFF") {
      throw new ServiceError("Akun staff tidak ditemukan.", 404);
    }

    await tx
      .update(users)
      .set({
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id));

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.STAFF_SESSIONS_REVOKE,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: id,
        reason: "Cabut semua sesi staff",
        before: { sessionVersion: target.sessionVersion },
        after: { sessionVersion: target.sessionVersion + 1 },
      },
      tx,
    );
  });
}
