import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BellRing,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumnIncreasing,
  ClipboardCheck,
  ClipboardList,
  Boxes,
  Camera,
  Coins,
  Cookie,
  CookingPot,
  CreditCard,
  Factory,
  HandCoins,
  HandPlatter,
  Handshake,
  History,
  House,
  IdCard,
  KeyRound,
  Landmark,
  LayoutDashboard,
  PackageCheck,
  QrCode,
  ReceiptText,
  ShieldCheck,
  ShoppingBasket,
  Store,
  Tags,
  TrendingUp,
  UserRound,
  UsersRound,
  Wallet,
  WalletCards,
  Warehouse,
} from "lucide-react";
import { FOLLOW_UP_HREF, NAV_BADGE_PERMISSIONS } from "@/lib/nav-badges";
import {
  hasAnyPermission,
  hasPermission,
  type Permission,
  type Role,
} from "@/lib/permissions";

export type { Role } from "@/lib/permissions";

export type NavItem = {
  href: string;
  label: string;
  /** Label pendek untuk bottom nav mobile. */
  shortLabel?: string;
  icon: LucideIcon;
  /** Permission tunggal yang dibutuhkan untuk melihat item ini. */
  permission?: Permission;
  /** Cukup salah satu permission ini (dipakai bila item lintas modul). */
  permissions?: readonly Permission[];
  /** Hanya untuk role ini, tidak bisa diubah lewat halaman Hak akses. */
  roles?: readonly Role[];
  /** Tampil langsung di bottom nav mobile. Sisanya masuk ke sheet "Menu". */
  mobile?: boolean;
  /** Batasi slot bottom nav hanya untuk role tertentu (mis. staff produksi). */
  mobileRoles?: readonly Role[];
  match?: (pathname: string) => boolean;
  /**
   * Sub-menu yang tampil di bawah item ini di sidebar dan sheet "Menu".
   * Tidak pernah masuk bottom nav mobile.
   */
  children?: NavItem[];
  /**
   * Query string filter yang ikut terbawa saat berpindah antar sub-menu,
   * mis. rentang tanggal dan cabang laporan.
   */
  carryParams?: readonly string[];
};

export type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

/** Filter laporan yang dibawa saat berpindah antar halaman laporan. */
export const REPORT_FILTER_PARAMS = [
  "from",
  "to",
  "branchId",
  "staffId",
  "businessUnitId",
] as const;

/**
 * Satu sumber kebenaran untuk navigasi semua role.
 * Menambah halaman baru cukup dengan menambah item di grup yang sesuai;
 * sidebar desktop, bottom nav mobile, dan sheet "Menu" mengikuti otomatis.
 */
export const navGroups: NavGroup[] = [
  // ---- Utama (admin/owner/developer) ----
  {
    id: "tindak-lanjut",
    label: "Utama",
    items: [
      {
        href: FOLLOW_UP_HREF,
        label: "Perlu Tindak Lanjut",
        shortLabel: "Tindak",
        icon: BellRing,
        permissions: NAV_BADGE_PERMISSIONS,
        mobile: true,
      },
    ],
  },

  // ---- Staff penjualan ----
  {
    id: "jualan",
    label: "Ruang jualan",
    items: [
      {
        href: "/dashboard",
        label: "Beranda",
        icon: House,
        permission: "shift:operate",
        mobile: true,
      },
      {
        href: "/shift",
        label: "Jualan",
        icon: ShoppingBasket,
        permission: "shift:operate",
        mobile: true,
        match: (p) => p === "/shift" || p.startsWith("/shift/"),
      },
      {
        href: "/riwayat",
        label: "Riwayat shift",
        shortLabel: "Riwayat",
        icon: History,
        permission: "shift:operate",
        mobile: true,
        match: (p) => p.startsWith("/riwayat") || p.startsWith("/shifts"),
      },
    ],
  },

  // ---- Staff produksi ----
  {
    id: "produksi",
    label: "Produksi",
    items: [
      {
        href: "/produksi",
        label: "Ruang produksi",
        shortLabel: "Produksi",
        icon: Factory,
        permission: "production:view",
        mobile: true,
        mobileRoles: ["STAFF_PRODUKSI"],
        match: (p) => p === "/produksi",
      },
      {
        href: "/produksi/laporan",
        label: "Laporan produksi",
        icon: ChartNoAxesColumnIncreasing,
        permission: "product_hpp:view",
      },
      {
        href: "/produksi/permintaan",
        label: "Barang dipakai dapur",
        shortLabel: "Pakai",
        icon: HandPlatter,
        permission: "production:view",
        mobile: true,
        mobileRoles: ["STAFF_PRODUKSI"],
      },
      {
        href: "/produksi/serah-terima",
        label: "Serah terima",
        shortLabel: "Serah",
        icon: Handshake,
        permission: "handover:manage",
        mobile: true,
        mobileRoles: ["STAFF_PRODUKSI"],
      },
      {
        href: "/admin/produksi/adonan",
        label: "Atur adonan",
        shortLabel: "Adonan",
        icon: CookingPot,
        permission: "inventory:manage",
      },
    ],
  },

  // ---- Gudang ----
  {
    id: "stok",
    label: "Gudang",
    items: [
      {
        href: "/admin/produksi/permintaan-gerobak",
        label: "Permintaan gerobak",
        icon: Store,
        permission: "inventory:manage",
      },
      {
        href: "/admin/produksi/stok",
        label: "Stok dagangan",
        icon: Cookie,
        permission: "production:view",
      },
      {
        href: "/admin/produksi/stok-barang",
        label: "Stok barang",
        icon: Warehouse,
        permission: "inventory:view",
      },
      {
        href: "/admin/produksi/pembelian",
        label: "Belanja barang",
        icon: ShoppingBasket,
        permission: "inventory:view",
      },
      {
        href: "/admin/alokasi-stok",
        label: "Alokasi stok",
        icon: PackageCheck,
        permission: "approvals:manage",
      },
      {
        href: "/admin/produksi/kartu-stok",
        label: "Kartu stok",
        icon: History,
        permission: "inventory:view",
      },
    ],
  },

  // ---- Admin ----
  {
    id: "pantau",
    label: "Pantau",
    items: [
      {
        href: "/admin",
        label: "Ringkasan",
        shortLabel: "Home",
        icon: LayoutDashboard,
        permission: "admin:dashboard",
        mobile: true,
        match: (p) => p === "/admin",
      },
      {
        href: "/admin/shift-berjalan",
        label: "Shift berjalan",
        icon: Activity,
        permission: "admin:dashboard",
      },
      {
        href: "/admin/laporan",
        label: "Laporan penjualan",
        shortLabel: "Laporan",
        icon: ChartNoAxesColumnIncreasing,
        permission: "reports:view",
        mobile: true,
        match: (p) => p.startsWith("/admin/laporan") || p.startsWith("/shifts"),
        carryParams: REPORT_FILTER_PARAMS,
        children: [
          {
            href: "/admin/laporan",
            label: "Ikhtisar",
            icon: ChartNoAxesColumnIncreasing,
            permission: "reports:view",
            match: (p) => p === "/admin/laporan",
          },
          {
            href: "/admin/laporan/omzet",
            label: "Tren omzet",
            icon: TrendingUp,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/bulanan",
            label: "Rekap bulanan",
            icon: CalendarDays,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/cabang",
            label: "Performa cabang",
            icon: Store,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/shift",
            label: "Semua shift",
            icon: CalendarRange,
            permission: "reports:view",
            match: (p) => p.startsWith("/admin/laporan/shift") || p.startsWith("/shifts"),
          },
          {
            href: "/admin/laporan/pembayaran",
            label: "Pembayaran",
            icon: WalletCards,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/kas",
            label: "Kas & setoran",
            icon: Coins,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/pengeluaran",
            label: "Pengeluaran",
            icon: Wallet,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/produk",
            label: "Produk terjual",
            icon: Cookie,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/stok",
            label: "Stok & sisa",
            icon: Boxes,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/staff",
            label: "Kinerja staff",
            icon: UserRound,
            permission: "reports:view",
          },
          {
            href: "/admin/laporan/transaksi",
            label: "Transaksi",
            icon: ReceiptText,
            permission: "reports:view",
          },
        ],
      },
    ],
  },
  {
    id: "persetujuan",
    label: "Persetujuan",
    items: [
      {
        href: "/admin/persetujuan/pengeluaran",
        label: "Setujui pengeluaran",
        icon: ClipboardCheck,
        permission: "approvals:manage",
      },
      {
        href: "/admin/persetujuan/qris",
        label: "Cocokkan QRIS",
        icon: QrCode,
        permission: "approvals:manage",
      },
      {
        href: "/admin/persetujuan/setoran",
        label: "Terima setoran",
        icon: Coins,
        permission: "approvals:manage",
      },
      {
        href: "/admin/persetujuan/master",
        label: "Usulan staff",
        icon: ClipboardList,
        permission: "approvals:manage",
      },
    ],
  },
  {
    id: "keuangan",
    label: "Keuangan",
    items: [
      {
        href: "/admin/keuangan",
        label: "Laporan keuangan",
        icon: Landmark,
        permission: "finance:view",
        match: (p) => p.startsWith("/admin/keuangan"),
        carryParams: ["from", "to", "businessUnitId", "branchId"],
        children: [
          {
            href: "/admin/keuangan",
            label: "Laba rugi",
            icon: ChartNoAxesColumnIncreasing,
            permission: "finance:view",
            match: (p) => p === "/admin/keuangan",
          },
          {
            href: "/admin/keuangan/buku-kas",
            label: "Buku kas umum",
            icon: Wallet,
            permission: "finance:view",
          },
          {
            href: "/admin/keuangan/arus-kas",
            label: "Arus kas",
            icon: Coins,
            permission: "finance:view",
          },
        ],
      },
      {
        href: "/admin/produksi/consumables",
        label: "Pemakaian barang gerobak",
        icon: Coins,
        permissions: ["reports:view", "finance:view"],
      },
      {
        href: "/admin/biaya-dapur",
        label: "Biaya & harga dapur",
        icon: CookingPot,
        roles: ["OWNER"],
      },
      {
        href: "/admin/kategori-pengeluaran",
        label: "Kategori pengeluaran",
        icon: Tags,
        permission: "master:manage",
      },
      {
        href: "/admin/metode-pembayaran",
        label: "Metode pembayaran",
        icon: CreditCard,
        permission: "master:manage",
      },
    ],
  },
  {
    id: "karyawan",
    label: "Karyawan",
    items: [
      {
        href: "/admin/jadwal",
        label: "Jadwal cabang",
        icon: CalendarCheck,
        permission: "schedule:manage",
      },
      {
        href: "/admin/absen",
        label: "Absen staff",
        icon: Camera,
        permission: "reports:view",
      },
      {
        href: "/admin/uang-harian",
        label: "Uang harian & gaji",
        icon: HandCoins,
        roles: ["OWNER"],
      },
      {
        href: "/admin/karyawan",
        label: "Data karyawan",
        icon: IdCard,
        roles: ["OWNER"],
      },
      {
        href: "/admin/staff",
        label: "Akun staff",
        icon: UsersRound,
        permission: "users:manage_staff",
      },
    ],
  },
  {
    id: "master",
    label: "Data master",
    items: [
      {
        href: "/admin/produk",
        label: "Produk",
        icon: Cookie,
        permission: "master:manage",
      },
      {
        href: "/admin/produksi/bahan-baku",
        label: "Data barang",
        icon: Boxes,
        permission: "inventory:view",
      },
      {
        href: "/admin/unit-usaha",
        label: "Unit usaha",
        icon: Building2,
        permission: "master:manage",
      },
      {
        href: "/admin/cabang",
        label: "Cabang",
        icon: Store,
        permission: "master:manage",
      },
    ],
  },

  {
    id: "sistem",
    label: "Sistem",
    items: [
      {
        href: "/admin/role",
        label: "Hak akses & role",
        icon: KeyRound,
        permission: "roles:manage",
      },
      {
        href: "/admin/audit",
        label: "Audit log",
        icon: ShieldCheck,
        permission: "audit:view",
      },
    ],
  },

  // ---- Semua role ----
  {
    id: "akun",
    label: "Akun",
    items: [
      {
        href: "/profil",
        label: "Profil saya",
        shortLabel: "Akun",
        icon: UserRound,
        mobile: true,
        match: (p) => p === "/profil",
      },
    ],
  },
];

function canAccessNavItem(
  item: NavItem,
  role: Role,
  permissions?: readonly Permission[],
) {
  if (item.roles && !item.roles.includes(role)) return false;
  if (
    item.permissions &&
    !hasAnyPermission(role, item.permissions, permissions)
  ) {
    return false;
  }
  if (item.permission && !hasPermission(role, item.permission, permissions)) {
    return false;
  }
  return true;
}

function withRoleMobileRule(item: NavItem, role: Role): NavItem {
  if (!item.mobileRoles) return item;
  return { ...item, mobile: item.mobileRoles.includes(role) };
}

/**
 * Grup navigasi yang boleh dilihat `role`, sudah difilter per permission.
 * `permissions` adalah permission efektif dari database; bila tidak diberikan,
 * dipakai matriks bawaan `ROLE_PERMISSIONS`.
 */
export function getNavForRole(
  role: Role,
  permissions?: readonly Permission[],
): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => canAccessNavItem(item, role, permissions))
        .map((item) =>
          withRoleMobileRule(
            item.children
              ? {
                  ...item,
                  children: item.children.filter((child) =>
                    canAccessNavItem(child, role, permissions),
                  ),
                }
              : item,
            role,
          ),
        )
        .filter((item) => !item.children || item.children.length > 0),
    }))
    .filter((group) => group.items.length > 0);
}

/** Alias lama; gunakan {@link getNavForRole} untuk kode baru. */
export const navForRole = getNavForRole;

export function getMobileNavForRole(
  role: Role,
  permissions?: readonly Permission[],
) {
  return mobileNav(getNavForRole(role, permissions));
}

export function isNavActive(item: NavItem, pathname: string) {
  if (item.match) return item.match(pathname);
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * Href dengan filter dari URL sekarang (`carryParams` milik item induk),
 * supaya rentang tanggal/cabang tidak hilang saat pindah sub-menu.
 */
export function hrefWithParams(
  href: string,
  carryParams: readonly string[] | undefined,
  current: URLSearchParams | null,
) {
  if (!carryParams || !current) return href;
  const next = new URLSearchParams();
  for (const key of carryParams) {
    const value = current.get(key);
    if (value) next.set(key, value);
  }
  const query = next.toString();
  return query ? `${href}?${query}` : href;
}

/** Bottom nav mobile muat maksimal 5 slot (termasuk tombol "Menu"). */
export const MOBILE_SLOTS = 5;

export function mobileNav(groups: NavGroup[]) {
  const all = groups.flatMap((g) => g.items);
  const flagged = all.filter((item) => item.mobile);
  const fitsWithoutMenu =
    flagged.length === all.length && all.length <= MOBILE_SLOTS;
  if (fitsWithoutMenu) return { primary: all, needsMenu: false };
  return { primary: flagged.slice(0, MOBILE_SLOTS - 1), needsMenu: true };
}
