/**
 * Helper badge navigasi yang murni (tanpa akses DB) agar aman dipakai dari
 * Server Component maupun Client Component (`app-shell.tsx`).
 */

import type { Permission } from "@/lib/permissions";

/** Href menu yang memiliki badge antrian; dipakai query, shell, dan test. */
export const NAV_BADGE_HREFS = {
  expenses: "/admin/persetujuan/pengeluaran",
  qris: "/admin/persetujuan/qris",
  settlements: "/admin/persetujuan/setoran",
  masterRequests: "/admin/persetujuan/master",
  allocations: "/admin/alokasi-stok",
  kitchenRequests: "/admin/produksi/permintaan",
  outletRequests: "/admin/produksi/permintaan-gerobak",
  staffRegistrations: "/admin/staff",
} as const;

/** Cukup salah satu izin ini untuk melihat angka merah di menu. */
export const NAV_BADGE_PERMISSIONS: readonly Permission[] = [
  "approvals:manage",
  "users:manage_staff",
  "inventory:manage",
];

/**
 * Format angka badge untuk ditampilkan. Nilai `<= 0` (atau tidak valid)
 * menghasilkan `null` supaya badge disembunyikan; nilai di atas 99 dipadatkan
 * menjadi `"99+"` agar tidak merusak layout sidebar/rail.
 */
export function formatBadgeCount(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const rounded = Math.trunc(count);
  return rounded > 99 ? "99+" : String(rounded);
}
