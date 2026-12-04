/**
 * Definisi role & permission CIBOM. Modul ini murni (tanpa akses DB / Next.js)
 * sehingga aman diimpor dari Server Component, API route, maupun Client
 * Component.
 *
 * Menambah/mengubah hak akses cukup dilakukan di `ROLE_PERMISSIONS`; navigasi,
 * proteksi halaman, dan API mengikuti otomatis.
 */

export const USER_ROLES = [
  "STAFF_PENJUALAN",
  "STAFF_PRODUKSI",
  "ADMIN",
  "OWNER",
  "DEVELOPER",
] as const;

export type Role = (typeof USER_ROLES)[number];

export const PERMISSIONS = [
  "shift:operate",
  "production:view",
  "admin:dashboard",
  "reports:view",
  "approvals:manage",
  "reversal:manage",
  "master:manage",
  "product_hpp:view",
  "product_hpp:edit",
  "finance:view",
  "finance:manage",
  "audit:view",
  "users:manage_staff",
  "users:manage_privileged",
  "users:manage_developer",
  "system:developer",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_LABELS: Record<Role, string> = {
  STAFF_PENJUALAN: "Staff Penjualan",
  STAFF_PRODUKSI: "Staff Produksi",
  ADMIN: "Admin",
  OWNER: "Owner",
  DEVELOPER: "Developer",
};

export const ROLE_LEVELS: Record<Role, number> = {
  STAFF_PENJUALAN: 10,
  STAFF_PRODUKSI: 10,
  ADMIN: 50,
  OWNER: 90,
  DEVELOPER: 100,
};

const ADMIN_PERMISSIONS: readonly Permission[] = [
  "production:view",
  "admin:dashboard",
  "reports:view",
  "approvals:manage",
  "reversal:manage",
  "master:manage",
  "product_hpp:view",
  "product_hpp:edit",
  "finance:view",
  "finance:manage",
  "audit:view",
  "users:manage_staff",
];

const OWNER_PERMISSIONS: readonly Permission[] = [
  ...ADMIN_PERMISSIONS,
  "users:manage_privileged",
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  STAFF_PENJUALAN: ["shift:operate"],
  STAFF_PRODUKSI: ["production:view"],
  ADMIN: ADMIN_PERMISSIONS,
  OWNER: OWNER_PERMISSIONS,
  DEVELOPER: [
    ...OWNER_PERMISSIONS,
    "users:manage_developer",
    "system:developer",
  ],
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export function hasAnyPermission(
  role: Role,
  permissions: readonly Permission[],
): boolean {
  if (permissions.length === 0) return true;
  return permissions.some((permission) => hasPermission(role, permission));
}

/**
 * Apakah `actorRole` boleh mengelola akun dengan `targetRole`.
 * Level akun menentukan permission yang dibutuhkan:
 * - Staff (penjualan/produksi) → `users:manage_staff`
 * - Admin/Owner → `users:manage_privileged`
 * - Developer → `users:manage_developer`
 */
export function canManageUserRole(
  actorRole: Role,
  targetRole: Role,
): boolean {
  if (targetRole === "DEVELOPER") {
    return hasPermission(actorRole, "users:manage_developer");
  }
  if (targetRole === "ADMIN" || targetRole === "OWNER") {
    return hasPermission(actorRole, "users:manage_privileged");
  }
  return hasPermission(actorRole, "users:manage_staff");
}

/** Daftar role yang boleh diberikan oleh `actorRole`. */
export function assignableRolesFor(actorRole: Role): Role[] {
  return USER_ROLES.filter((role) => canManageUserRole(actorRole, role));
}

/** Halaman awal setelah login sesuai role. */
export function homePathForRole(role: Role): string {
  if (role === "STAFF_PENJUALAN") return "/dashboard";
  if (role === "STAFF_PRODUKSI") return "/produksi";
  return "/admin";
}

/** Role dengan wewenang tertinggi (owner/developer). */
export function isPrivilegedRole(role: Role): boolean {
  return role === "OWNER" || role === "DEVELOPER";
}
