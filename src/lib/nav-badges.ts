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
  handovers: "/produksi/serah-terima",
  kitchenRequests: "/admin/produksi/permintaan",
  outletRequests: "/admin/produksi/permintaan-gerobak",
  staffRegistrations: "/admin/staff",
} as const;

/** Shift yang ditutup sistem dan menunggu uang serta barangnya diisi. */
export const INCOMPLETE_SHIFTS_HREF =
  "/admin/persetujuan/setoran?status=belum-lengkap";

/** Halaman gabungan seluruh antrian yang perlu ditindak lanjuti. */
export const FOLLOW_UP_HREF = "/admin/tindak-lanjut";

/** Cukup salah satu izin ini untuk membuka halaman tindak lanjut. */
export const NAV_BADGE_PERMISSIONS: readonly Permission[] = [
  "approvals:manage",
  "users:manage_staff",
  "inventory:manage",
];

/**
 * Izin yang punya angka merah di menu. Dapur hanya melihat angka serah terima,
 * tanpa halaman tindak lanjut milik admin.
 */
export const BADGE_POLL_PERMISSIONS: readonly Permission[] = [
  ...NAV_BADGE_PERMISSIONS,
  "handover:manage",
];

/**
 * Metadata aksi antrian dalam urutan prioritas operasional untuk halaman
 * "Perlu Tindak Lanjut".
 */
export const FOLLOW_UP_ACTIONS = [
  {
    href: INCOMPLETE_SHIFTS_HREF,
    label: "Shift lupa ditutup",
    description: "Ditutup sistem jam 02.00, uang dan sisa barang belum diisi",
  },
  {
    href: NAV_BADGE_HREFS.allocations,
    label: "Alokasi stok",
    description: "Permintaan restock & selisih kiriman dagangan",
  },
  {
    href: NAV_BADGE_HREFS.handovers,
    label: "Serah terima dagangan",
    description: "Barang yang dibawa staff belum dicek dapur",
  },
  {
    href: NAV_BADGE_HREFS.outletRequests,
    label: "Permintaan gerobak",
    description: "Permintaan barang gerobak & selisih kiriman",
  },
  {
    href: NAV_BADGE_HREFS.kitchenRequests,
    label: "Permintaan dapur",
    description: "Permintaan bahan baku dari dapur ke gudang",
  },
  {
    href: NAV_BADGE_HREFS.expenses,
    label: "Pengeluaran",
    description: "Pengeluaran shift menunggu persetujuan",
  },
  {
    href: NAV_BADGE_HREFS.qris,
    label: "Rekonsiliasi QRIS",
    description: "Transaksi QRIS menunggu pencocokan mutasi",
  },
  {
    href: NAV_BADGE_HREFS.settlements,
    label: "Setoran shift",
    description: "Setoran tutup shift menunggu verifikasi",
  },
  {
    href: NAV_BADGE_HREFS.masterRequests,
    label: "Pengajuan master",
    description: "Pengajuan produk atau cabang baru",
  },
  {
    href: NAV_BADGE_HREFS.staffRegistrations,
    label: "Pendaftaran staff",
    description: "Pendaftaran akun staff menunggu verifikasi",
  },
] as const;

/** Jumlahkan seluruh badge valid (> 0) dari peta antrian. */
export function sumPendingBadges(
  badges: Record<string, number> | undefined,
): number {
  if (!badges) return 0;
  let total = 0;
  for (const value of Object.values(badges)) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const rounded = Math.trunc(value);
    if (rounded > 0) total += rounded;
  }
  return total;
}

/** Daftar aksi antrian yang memiliki count > 0 sesuai urutan prioritas. */
export function buildFollowUpItems(
  badges: Record<string, number> | undefined,
) {
  const items: Array<{
    href: string;
    label: string;
    description: string;
    count: number;
  }> = [];
  if (!badges) return items;
  for (const action of FOLLOW_UP_ACTIONS) {
    const value = badges[action.href];
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const count = Math.trunc(value);
    if (count > 0) {
      items.push({
        href: action.href,
        label: action.label,
        description: action.description,
        count,
      });
    }
  }
  return items;
}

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
