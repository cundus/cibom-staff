import { cache } from "react";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { rolePermissions, users } from "@/db/schema";
import {
  ROLE_PERMISSIONS,
  USER_ROLES,
  normalizeRolePermissions,
  type Permission,
  type Role,
} from "@/lib/permissions";

export type RolePermissionOverview = {
  role: Role;
  permissions: readonly Permission[];
  defaultPermissions: readonly Permission[];
  isCustomized: boolean;
  userCount: number;
  activeUserCount: number;
  updatedAt: string | null;
  updatedByName: string | null;
};

function samePermissions(
  a: readonly Permission[],
  b: readonly Permission[],
): boolean {
  return a.length === b.length && a.every((permission, i) => permission === b[i]);
}

const ROLE_PERMISSION_CACHE_TTL_MS = 60_000;

type StoredRolePermission = {
  role: Role;
  permissions: Permission[];
};

let rolePermissionCache: {
  rows: StoredRolePermission[];
  expiresAt: number;
} | null = null;

/** Hapus cache lintas request setelah override permission role berubah. */
export function invalidateRolePermissionCache(): void {
  rolePermissionCache = null;
}

async function readRolePermissionRows(): Promise<StoredRolePermission[]> {
  const now = Date.now();
  if (rolePermissionCache && rolePermissionCache.expiresAt > now) {
    return rolePermissionCache.rows;
  }

  const rows = await db
    .select({
      role: rolePermissions.role,
      permissions: rolePermissions.permissions,
    })
    .from(rolePermissions);

  rolePermissionCache = {
    rows,
    expiresAt: now + ROLE_PERMISSION_CACHE_TTL_MS,
  };
  return rows;
}

/**
 * Permission efektif semua role: gabungan override `role_permissions` dengan
 * bawaan `ROLE_PERMISSIONS`, lalu dinormalisasi (anti-lockout + urutan stabil).
 * Di-cache per request (React `cache`) dan lintas request (TTL 60 detik) agar
 * navigasi, halaman, dan guard API tidak bolak-balik membaca tabel yang sama.
 */
export const getRolePermissionMap = cache(
  async (): Promise<Record<Role, readonly Permission[]>> => {
    const rows = await readRolePermissionRows();

    const stored = new Map<Role, readonly Permission[]>(
      rows.map((row) => [row.role, row.permissions]),
    );

    const result = {} as Record<Role, readonly Permission[]>;
    for (const role of USER_ROLES) {
      result[role] = normalizeRolePermissions(
        role,
        stored.get(role) ?? ROLE_PERMISSIONS[role],
      );
    }
    return result;
  },
);

export async function getPermissionsForRole(
  role: Role,
): Promise<readonly Permission[]> {
  const map = await getRolePermissionMap();
  return map[role];
}

/** Ringkasan 5 role untuk halaman Hak akses & role. */
export async function getRoleManagementOverview(): Promise<
  RolePermissionOverview[]
> {
  const [map, overrides, counts] = await Promise.all([
    getRolePermissionMap(),
    db
      .select({
        role: rolePermissions.role,
        updatedAt: rolePermissions.updatedAt,
        updatedByName: users.name,
      })
      .from(rolePermissions)
      .leftJoin(users, eq(users.id, rolePermissions.updatedById)),
    db
      .select({
        role: users.role,
        userCount: sql<number>`count(*)`.mapWith(Number),
        activeUserCount:
          sql<number>`count(*) filter (where ${users.isActive})`.mapWith(Number),
      })
      .from(users)
      .groupBy(users.role),
  ]);

  const overridesByRole = new Map(
    overrides.map((row) => [row.role, row]),
  );
  const countsByRole = new Map(counts.map((row) => [row.role, row]));

  return USER_ROLES.map((role) => {
    const permissions = map[role];
    const defaults = ROLE_PERMISSIONS[role];
    const override = overridesByRole.get(role);
    const count = countsByRole.get(role);

    return {
      role,
      permissions,
      defaultPermissions: defaults,
      isCustomized: !samePermissions(permissions, defaults),
      userCount: count?.userCount ?? 0,
      activeUserCount: count?.activeUserCount ?? 0,
      updatedAt: override?.updatedAt.toISOString() ?? null,
      updatedByName: override?.updatedByName ?? null,
    };
  });
}
