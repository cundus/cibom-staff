import { and, eq, inArray, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  canManageUserRole,
  isPrivilegedRole,
  type Permission,
  type Role,
} from "@/lib/permissions";
import {
  invalidateAuthUserCache,
} from "@/lib/auth-cache";
import { normalizeEmail, normalizePhone } from "@/lib/normalize";
import { hashPassword, DEFAULT_INITIAL_PASSWORD } from "@/lib/password";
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

/** Aktor yang menjalankan aksi manajemen akun. */
export type StaffActor = {
  id: string;
  role: Role;
  /** Permission efektif dari database; opsional agar pemanggil lama tetap valid. */
  permissions?: readonly Permission[];
};

const staffColumns = {
  id: users.id,
  name: users.name,
  username: users.username,
  email: users.email,
  phone: users.phone,
  isActive: users.isActive,
  mustChangePassword: users.mustChangePassword,
  role: users.role,
  createdAt: users.createdAt,
};

/** Role privileged yang harus selalu menyisakan minimal satu akun aktif. */
const PRIVILEGED_ROLES = ["OWNER", "DEVELOPER"] as const;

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

export async function createStaff(input: StaffCreateInput, actor: StaffActor) {
  if (!canManageUserRole(actor.role, input.role, actor.permissions)) {
    throw new ServiceError(
      "Anda tidak memiliki izin untuk membuat akun dengan role tersebut.",
      403,
    );
  }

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
            role: input.role,
          })
          .returning(staffColumns),
      duplicateAccount,
    );

    await recordAudit(
      {
        actorId: actor.id,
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
          role: staff.role,
        },
      },
      tx,
    );

    return { ...staff, createdAt: staff.createdAt.toISOString() };
  });
}

/**
 * Ubah akun pengguna. Menonaktifkan akun langsung membatalkan sesi, shift tetap
 * terbuka. Password dan hash-nya tidak pernah disimpan ke audit log.
 *
 * Hierarki role dijaga di service, bukan hanya di UI: aktor hanya boleh
 * mengubah akun yang levelnya boleh ia kelola, baik role lama maupun role baru.
 */
export async function updateStaff(
  id: string,
  input: StaffUpdateInput,
  actor: StaffActor,
) {
  const identity = normalizeIdentity(input);
  const passwordHash = input.password
    ? await hashPassword(input.password)
    : null;

  const result = await db.transaction(async (tx) => {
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
    if (!existing) {
      throw new ServiceError("Akun tidak ditemukan.", 404);
    }

    if (!canManageUserRole(actor.role, existing.role, actor.permissions)) {
      throw new ServiceError(
        "Anda tidak memiliki izin untuk mengubah akun ini.",
        403,
      );
    }

    const nextRole = input.role ?? existing.role;
    if (
      nextRole !== existing.role &&
      !canManageUserRole(actor.role, nextRole, actor.permissions)
    ) {
      throw new ServiceError(
        "Anda tidak memiliki izin untuk mengubah role akun ini.",
        403,
      );
    }

    const isSelf = id === actor.id;
    if (isSelf && !input.isActive) {
      throw new ServiceError(
        "Anda tidak dapat menonaktifkan akun sendiri.",
        400,
      );
    }
    if (isSelf && nextRole !== existing.role) {
      throw new ServiceError(
        "Anda tidak dapat mengubah role akun sendiri.",
        400,
      );
    }

    const losesPrivilege =
      existing.isActive &&
      isPrivilegedRole(existing.role) &&
      (!input.isActive || !isPrivilegedRole(nextRole));
    if (losesPrivilege) {
      const [otherPrivileged] = await tx
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(users)
        .where(
          and(
            ne(users.id, id),
            eq(users.isActive, true),
            inArray(users.role, PRIVILEGED_ROLES),
          ),
        );
      if ((otherPrivileged?.count ?? 0) === 0) {
        throw new ServiceError(
          "Minimal harus ada satu akun Owner atau Developer yang aktif.",
          409,
        );
      }
    }

    await assertIdentityAvailable(identity, id);

    const roleChanged = nextRole !== existing.role;
    const passwordChanged = Boolean(input.password);
    const invalidateSessions =
      passwordChanged || !input.isActive || roleChanged;

    const [staff] = await onUniqueViolation(
      () =>
        tx
          .update(users)
          .set({
            name: input.name,
            ...identity,
            isActive: input.isActive,
            role: nextRole,
            updatedAt: new Date(),
            ...(passwordHash ? { passwordHash } : {}),
            // Ganti password, nonaktifkan akun, atau ubah role = sesi lama
            // langsung tidak berlaku.
            ...(invalidateSessions
              ? { sessionVersion: sql`${users.sessionVersion} + 1` }
              : {}),
          })
          .where(eq(users.id, id))
          .returning(staffColumns),
      duplicateAccount,
    );

    const sessionVersion = invalidateSessions
      ? existing.sessionVersion + 1
      : existing.sessionVersion;

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.STAFF_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: id,
        reason: staffUpdateReason(existing.isActive, input, roleChanged),
        before: {
          name: existing.name,
          username: existing.username,
          email: existing.email,
          phone: existing.phone,
          isActive: existing.isActive,
          sessionVersion: existing.sessionVersion,
          passwordChanged: false,
          role: existing.role,
        },
        after: {
          name: staff.name,
          username: staff.username,
          email: staff.email,
          phone: staff.phone,
          isActive: staff.isActive,
          sessionVersion,
          passwordChanged,
          role: staff.role,
        },
      },
      tx,
    );

    return { ...staff, createdAt: staff.createdAt.toISOString() };
  });
  invalidateAuthUserCache(id);
  return result;
}

function staffUpdateReason(
  wasActive: boolean,
  input: StaffUpdateInput,
  roleChanged: boolean,
) {
  const passwordChanged = Boolean(input.password);
  if (roleChanged && passwordChanged) {
    return "Reset password & ubah role akun staff";
  }
  if (roleChanged) return "Ubah role akun staff";
  if (passwordChanged && !input.isActive) {
    return "Reset password & nonaktifkan akun staff";
  }
  if (passwordChanged) return "Reset password & ubah data staff";
  if (!wasActive && input.isActive) return "Aktifkan kembali akun staff";
  if (wasActive && !input.isActive) return "Nonaktifkan akun staff";
  return "Ubah data staff";
}

/**
 * Keluarkan pengguna dari semua perangkat dengan menaikkan `session_version`.
 * Bisa dipakai kapan saja, termasuk saat staff masih punya shift berjalan.
 */
export async function revokeStaffSessions(id: string, actor: StaffActor) {
  await db.transaction(async (tx) => {
    const [target] = await tx
      .select({
        role: users.role,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, id))
      .for("update")
      .limit(1);
    if (!target) {
      throw new ServiceError("Akun tidak ditemukan.", 404);
    }

    if (!canManageUserRole(actor.role, target.role, actor.permissions)) {
      throw new ServiceError(
        "Anda tidak memiliki izin untuk mengubah akun ini.",
        403,
      );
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
        actorId: actor.id,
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
  invalidateAuthUserCache(id);
}

/**
 * Reset password akun staff kembali ke password awal (123456) dan wajibkan
 * ganti password pada login berikutnya. Khusus Admin/Owner/Developer dan tidak
 * boleh untuk akun sendiri. Password/hash tidak pernah ditulis ke audit log.
 */
export async function resetStaffPassword(id: string, actor: StaffActor) {
  const allowedRoles: readonly Role[] = ["ADMIN", "OWNER", "DEVELOPER"];
  if (!allowedRoles.includes(actor.role)) {
    throw new ServiceError(
      "Hanya Admin atau Owner yang dapat mereset password.",
      403,
    );
  }
  if (id === actor.id) {
    throw new ServiceError(
      "Anda tidak dapat mereset password akun sendiri.",
      400,
    );
  }

  const passwordHash = await hashPassword(DEFAULT_INITIAL_PASSWORD);

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        role: users.role,
        isActive: users.isActive,
        mustChangePassword: users.mustChangePassword,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Akun tidak ditemukan.", 404);
    }

    if (!canManageUserRole(actor.role, existing.role, actor.permissions)) {
      throw new ServiceError(
        "Anda tidak memiliki izin untuk mengubah akun ini.",
        403,
      );
    }

    const [staff] = await tx
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: true,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning(staffColumns);

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.STAFF_PASSWORD_RESET,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: id,
        reason: "Reset password akun staff ke password awal",
        before: {
          mustChangePassword: existing.mustChangePassword,
          sessionVersion: existing.sessionVersion,
        },
        after: {
          mustChangePassword: true,
          sessionVersion: existing.sessionVersion + 1,
          passwordReset: true,
        },
      },
      tx,
    );

    return { ...staff, createdAt: staff.createdAt.toISOString() };
  });
  invalidateAuthUserCache(id);
  return result;
}

/**
 * Ganti password milik sendiri. Menolak password awal dan menaikkan
 * `sessionVersion` agar sesi lama (termasuk yang dipakai untuk login pertama)
 * langsung tidak berlaku. Pemanggil membuat sesi baru dengan versi terbaru.
 */
export async function changeOwnPassword(userId: string, newPassword: string) {
  if (newPassword === DEFAULT_INITIAL_PASSWORD) {
    throw new ServiceError(
      "Password baru tidak boleh sama dengan password awal (123456).",
      400,
    );
  }

  const passwordHash = await hashPassword(newPassword);

  const result = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        role: users.role,
        isActive: users.isActive,
        mustChangePassword: users.mustChangePassword,
        sessionVersion: users.sessionVersion,
      })
      .from(users)
      .where(eq(users.id, userId))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Akun tidak ditemukan.", 404);
    }
    if (!existing.isActive) {
      throw new ServiceError(
        "Akun ini sedang dinonaktifkan. Hubungi admin CIBOM.",
        403,
      );
    }
    if (!existing.mustChangePassword) {
      throw new ServiceError(
        "Akun Anda tidak sedang dalam status wajib ganti password.",
        403,
      );
    }

    await tx
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: false,
        sessionVersion: sql`${users.sessionVersion} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));

    await recordAudit(
      {
        actorId: userId,
        action: AUDIT_ACTIONS.STAFF_PASSWORD_CHANGE,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: userId,
        reason: "Ganti password akun",
        before: {
          mustChangePassword: existing.mustChangePassword,
          sessionVersion: existing.sessionVersion,
        },
        after: {
          mustChangePassword: false,
          sessionVersion: existing.sessionVersion + 1,
        },
      },
      tx,
    );

    return {
      id: userId,
      role: existing.role,
      sessionVersion: existing.sessionVersion + 1,
    };
  });
  invalidateAuthUserCache(userId);
  return result;
}

