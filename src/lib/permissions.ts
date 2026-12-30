/**
 * Definisi role & permission CIBOM. Modul ini murni (tanpa akses DB / Next.js)
 * sehingga aman diimpor dari Server Component, API route, maupun Client
 * Component.
 *
 * Menambah/mengubah hak akses bawaan cukup dilakukan di `ROLE_PERMISSIONS`;
 * navigasi, proteksi halaman, dan API mengikuti otomatis. Pemilik (OWNER) dan
 * Developer dapat menyesuaikan permission per role dari `/admin/role`; hasil
 * penyesuaian itu disimpan di tabel `role_permissions`.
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
  "production:operate",
  "handover:manage",
  "schedule:manage",
  "inventory:view",
  "inventory:manage",
  "inventory:master",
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
  "roles:manage",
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

/**
 * Kelompok permission untuk halaman `/admin/role`. Urutan kunci mengikuti
 * urutan tampilan grup di UI; setiap permission muncul tepat satu kali.
 */
export const PERMISSION_GROUPS: Record<string, readonly Permission[]> = {
  "Operasional & Produksi": [
    "shift:operate",
    "production:view",
    "production:operate",
    "handover:manage",
    "schedule:manage",
    "inventory:view",
    "inventory:manage",
    "inventory:master",
  ],
  "Pantau & Laporan": ["admin:dashboard", "reports:view", "audit:view"],
  "Persetujuan & Koreksi": ["approvals:manage", "reversal:manage"],
  "Data Master & HPP": [
    "master:manage",
    "product_hpp:view",
    "product_hpp:edit",
  ],
  Keuangan: ["finance:view", "finance:manage"],
  "Akun & Sistem": [
    "users:manage_staff",
    "users:manage_privileged",
    "users:manage_developer",
    "roles:manage",
    "system:developer",
  ],
};

export const PERMISSION_META: Record<
  Permission,
  { label: string; description: string; group: string }
> = {
  "shift:operate": {
    label: "Operasikan shift",
    description: "Buka/tutup shift, catat penjualan dan pengeluaran kasir.",
    group: "Operasional & Produksi",
  },
  "production:view": {
    label: "Lihat ruang produksi",
    description: "Akses halaman produksi dan kebutuhan stok harian.",
    group: "Operasional & Produksi",
  },
  "production:operate": {
    label: "Operasikan produksi",
    description:
      "Mencatat dan membatalkan batch produksi harian beserta pemakaian bahan.",
    group: "Operasional & Produksi",
  },
  "handover:manage": {
    label: "Serah terima dagangan",
    description:
      "Mencatat dan menyetujui dagangan yang dibawa staff dari dapur, tanpa akses setoran.",
    group: "Operasional & Produksi",
  },
  "schedule:manage": {
    label: "Atur jadwal cabang",
    description:
      "Menentukan siapa jaga di cabang mana, mencatat libur, dan pindah mendadak.",
    group: "Operasional & Produksi",
  },
  "inventory:view": {
    label: "Lihat inventori dapur",
    description:
      "Melihat stok bahan baku, pembelian, dan riwayat mutasi stok.",
    group: "Operasional & Produksi",
  },
  "inventory:manage": {
    label: "Kelola inventori dapur",
    description:
      "Mengatur data barang, belanja bahan, adonan, dan stock opname.",
    group: "Operasional & Produksi",
  },
  "inventory:master": {
    label: "Kelola data barang",
    description:
      "Menambah dan melengkapi data barang (satuan, isi, kategori) tanpa akses belanja, adonan, harga, atau stok.",
    group: "Operasional & Produksi",
  },
  "admin:dashboard": {
    label: "Dashboard admin",
    description: "Melihat ringkasan operasional dan seluruh cabang.",
    group: "Pantau & Laporan",
  },
  "reports:view": {
    label: "Lihat laporan",
    description: "Membuka laporan penjualan, kas, stok, dan kinerja staff.",
    group: "Pantau & Laporan",
  },
  "audit:view": {
    label: "Lihat audit log",
    description: "Melihat jejak aksi sensitif beserta nilai sebelum/sesudah.",
    group: "Pantau & Laporan",
  },
  "approvals:manage": {
    label: "Kelola persetujuan",
    description: "Menyetujui pengeluaran, rekonsiliasi QRIS, dan setoran shift.",
    group: "Persetujuan & Koreksi",
  },
  "reversal:manage": {
    label: "Kelola koreksi",
    description: "Membatalkan transaksi serta membuka kembali data terkunci.",
    group: "Persetujuan & Koreksi",
  },
  "master:manage": {
    label: "Kelola data master",
    description: "Mengatur produk, cabang, dan kategori pengeluaran.",
    group: "Data Master & HPP",
  },
  "product_hpp:view": {
    label: "Lihat HPP",
    description: "Melihat harga pokok penjualan pada data produk.",
    group: "Data Master & HPP",
  },
  "product_hpp:edit": {
    label: "Ubah HPP",
    description: "Mengubah nominal harga pokok penjualan produk.",
    group: "Data Master & HPP",
  },
  "finance:view": {
    label: "Lihat keuangan",
    description: "Melihat laba rugi, buku kas, dan arus kas.",
    group: "Keuangan",
  },
  "finance:manage": {
    label: "Kelola keuangan",
    description: "Mencatat dan membatalkan transaksi keuangan umum.",
    group: "Keuangan",
  },
  "users:manage_staff": {
    label: "Kelola akun staff",
    description: "Menambah, mengubah, dan mengeluarkan akun staff.",
    group: "Akun & Sistem",
  },
  "users:manage_privileged": {
    label: "Kelola akun privileged",
    description: "Mengelola akun Admin dan Owner.",
    group: "Akun & Sistem",
  },
  "users:manage_developer": {
    label: "Kelola akun Developer",
    description: "Mengelola akun Developer. Khusus role Developer.",
    group: "Akun & Sistem",
  },
  "roles:manage": {
    label: "Kelola hak akses role",
    description: "Mengatur permission setiap role dari halaman Hak akses.",
    group: "Akun & Sistem",
  },
  "system:developer": {
    label: "Akses sistem Developer",
    description: "Akses penuh ke seluruh sistem. Khusus role Developer.",
    group: "Akun & Sistem",
  },
};

const ADMIN_PERMISSIONS: readonly Permission[] = [
  "production:view",
  "production:operate",
  "handover:manage",
  "schedule:manage",
  "inventory:view",
  "inventory:manage",
  "inventory:master",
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
  "roles:manage",
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  STAFF_PENJUALAN: ["shift:operate"],
  STAFF_PRODUKSI: [
    "production:view",
    "production:operate",
    "handover:manage",
    "inventory:view",
  ],
  ADMIN: ADMIN_PERMISSIONS,
  OWNER: OWNER_PERMISSIONS,
  DEVELOPER: [
    ...OWNER_PERMISSIONS,
    "users:manage_developer",
    "system:developer",
  ],
};

/**
 * Permission yang hanya boleh dimiliki DEVELOPER. Role lain tidak boleh
 * diberikan permission ini, bahkan lewat pengaturan `/admin/role`.
 */
export const DEVELOPER_ONLY_PERMISSIONS: readonly Permission[] = [
  "users:manage_developer",
  "system:developer",
];

/**
 * Permission yang tidak boleh dicabut dari OWNER agar selalu ada akun dengan
 * akses penuh dan halaman pengaturan role tidak bisa mengunci diri sendiri.
 */
export const OWNER_LOCKED_PERMISSIONS: readonly Permission[] = [
  "admin:dashboard",
  "roles:manage",
  "users:manage_staff",
  "users:manage_privileged",
];

/** DEVELOPER selalu memiliki akses penuh dan tidak dapat diubah dari UI. */
export function isRoleEditable(role: Role): boolean {
  return role !== "DEVELOPER";
}

/**
 * Status kunci sebuah permission untuk role:
 * - `always_on` → selalu aktif dan tidak bisa dimatikan.
 * - `always_off` → tidak pernah bisa diberikan (khusus Developer).
 * - `null` → bebas diatur.
 */
export function isPermissionLockedForRole(
  role: Role,
  permission: Permission,
): "always_on" | "always_off" | null {
  if (role === "DEVELOPER") return "always_on";
  if (DEVELOPER_ONLY_PERMISSIONS.includes(permission)) return "always_off";
  if (role === "OWNER" && OWNER_LOCKED_PERMISSIONS.includes(permission)) {
    return "always_on";
  }
  return null;
}

/**
 * Normalisasi permission sebelum disimpan/dipakai:
 * - DEVELOPER selalu mendapat seluruh permission.
 * - Role lain: buang duplikat & nilai tidak dikenal, buang permission khusus
 *   Developer, dan pastikan permission anti-lockout OWNER tetap ada.
 * - Hasil selalu diurutkan sesuai urutan `PERMISSIONS` agar diff stabil.
 */
export function normalizeRolePermissions(
  role: Role,
  input: readonly Permission[],
): Permission[] {
  if (role === "DEVELOPER") return [...PERMISSIONS];

  const valid = new Set<Permission>(PERMISSIONS);
  const granted = new Set<Permission>();
  for (const permission of input) {
    if (!valid.has(permission)) continue;
    if (DEVELOPER_ONLY_PERMISSIONS.includes(permission)) continue;
    granted.add(permission);
  }

  if (role === "OWNER") {
    for (const permission of OWNER_LOCKED_PERMISSIONS) granted.add(permission);
  }

  return PERMISSIONS.filter((permission) => granted.has(permission));
}

export function hasPermission(
  role: Role,
  permission: Permission,
  effectivePermissions: readonly Permission[] = ROLE_PERMISSIONS[role],
): boolean {
  return effectivePermissions.includes(permission);
}

export function hasAnyPermission(
  role: Role,
  permissions: readonly Permission[],
  effectivePermissions: readonly Permission[] = ROLE_PERMISSIONS[role],
): boolean {
  if (permissions.length === 0) return true;
  return permissions.some((permission) =>
    hasPermission(role, permission, effectivePermissions),
  );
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
  effectivePermissions: readonly Permission[] = ROLE_PERMISSIONS[actorRole],
): boolean {
  if (targetRole === "DEVELOPER") {
    return hasPermission(
      actorRole,
      "users:manage_developer",
      effectivePermissions,
    );
  }
  if (targetRole === "ADMIN" || targetRole === "OWNER") {
    return hasPermission(
      actorRole,
      "users:manage_privileged",
      effectivePermissions,
    );
  }
  return hasPermission(actorRole, "users:manage_staff", effectivePermissions);
}

/** Daftar role yang boleh diberikan oleh `actorRole`. */
export function assignableRolesFor(
  actorRole: Role,
  effectivePermissions: readonly Permission[] = ROLE_PERMISSIONS[actorRole],
): Role[] {
  return USER_ROLES.filter((role) =>
    canManageUserRole(actorRole, role, effectivePermissions),
  );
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
