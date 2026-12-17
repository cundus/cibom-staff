import { eq } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import { rolePermissions } from "@/db/schema";
import {
  ROLE_PERMISSIONS,
  isRoleEditable,
  normalizeRolePermissions,
  type Permission,
  type Role,
} from "@/lib/permissions";
import { invalidateRolePermissionCache } from "@/queries/role-permissions";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
} from "./audit";
import { ServiceError } from "./errors";

export type RolePermissionActor = { id: string; role: Role };

export type RolePermissionUpdateResult = {
  role: Role;
  permissions: Permission[];
  updatedAt: string | null;
};

const DEVELOPER_LOCKED =
  "Role Developer selalu memiliki akses penuh dan tidak dapat diubah.";

async function readStoredPermissions(tx: DbExecutor, role: Role) {
  const [row] = await tx
    .select({ permissions: rolePermissions.permissions })
    .from(rolePermissions)
    .where(eq(rolePermissions.role, role))
    .for("update")
    .limit(1);
  return row?.permissions ?? null;
}

/**
 * Simpan override permission sebuah role. DEVELOPER selalu ditolak karena
 * role tersebut adalah jalur pemulihan terakhir (full access, tidak bisa
 * dikunci dari UI). Input dinormalisasi agar permission khusus Developer
 * tidak pernah bocor ke role lain dan OWNER tidak kehilangan akses inti.
 */
export async function updateRolePermissions(
  role: Role,
  permissions: Permission[],
  actor: RolePermissionActor,
): Promise<RolePermissionUpdateResult> {
  if (!isRoleEditable(role)) {
    throw new ServiceError(DEVELOPER_LOCKED, 400);
  }

  const nextPermissions = normalizeRolePermissions(role, permissions);

  const result = await db.transaction(async (tx) => {
    const beforePermissions =
      (await readStoredPermissions(tx, role)) ?? [...ROLE_PERMISSIONS[role]];
    const updatedAt = new Date();

    await tx
      .insert(rolePermissions)
      .values({
        role,
        permissions: nextPermissions,
        updatedAt,
        updatedById: actor.id,
      })
      .onConflictDoUpdate({
        target: rolePermissions.role,
        set: {
          permissions: nextPermissions,
          updatedAt,
          updatedById: actor.id,
        },
      });

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.ROLE_PERMISSION_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.ROLE_PERMISSION,
        entityId: role,
        reason: "Ubah hak akses role",
        before: { permissions: beforePermissions },
        after: { permissions: nextPermissions },
      },
      tx,
    );

    return {
      role,
      permissions: nextPermissions,
      updatedAt: updatedAt.toISOString(),
    };
  });
  invalidateRolePermissionCache();
  return result;
}

/**
 * Hapus override role sehingga kembali memakai permission bawaan sistem.
 * DEVELOPER tetap tidak dapat diubah.
 */
export async function resetRolePermissions(
  role: Role,
  actor: RolePermissionActor,
): Promise<RolePermissionUpdateResult> {
  if (!isRoleEditable(role)) {
    throw new ServiceError(DEVELOPER_LOCKED, 400);
  }

  const defaultPermissions = normalizeRolePermissions(role, ROLE_PERMISSIONS[role]);

  const result = await db.transaction(async (tx) => {
    const beforePermissions =
      (await readStoredPermissions(tx, role)) ?? [...ROLE_PERMISSIONS[role]];

    await tx
      .delete(rolePermissions)
      .where(eq(rolePermissions.role, role));

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.ROLE_PERMISSION_RESET,
        entityType: AUDIT_ENTITY_TYPES.ROLE_PERMISSION,
        entityId: role,
        reason: "Reset hak akses role ke bawaan",
        before: { permissions: beforePermissions },
        after: { permissions: defaultPermissions },
      },
      tx,
    );

    return {
      role,
      permissions: defaultPermissions,
      updatedAt: null,
    };
  });
  invalidateRolePermissionCache();
  return result;
}
