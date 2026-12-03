import type { LucideIcon } from "lucide-react";
import {
  CalendarDays,
  CalendarRange,
  ChartNoAxesColumnIncreasing,
  ClipboardCheck,
  Boxes,
  Coins,
  Cookie,
  History,
  House,
  Landmark,
  LayoutDashboard,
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
} from "lucide-react";

export type Role = "ADMIN" | "STAFF";

export type NavItem = {
  href: string;
  label: string;
  /** Label pendek untuk bottom nav mobile. */
  shortLabel?: string;
  icon: LucideIcon;
  roles: Role[];
  /** Tampil langsung di bottom nav mobile. Sisanya masuk ke sheet "Menu". */
  mobile?: boolean;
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
export const REPORT_FILTER_PARAMS = ["from", "to", "branchId", "staffId"] as const;

/**
 * Satu sumber kebenaran untuk navigasi semua role.
 * Menambah halaman baru cukup dengan menambah item di grup yang sesuai;
 * sidebar desktop, bottom nav mobile, dan sheet "Menu" mengikuti otomatis.
 */
export const navGroups: NavGroup[] = [
  // ---- Staff ----
  {
    id: "jualan",
    label: "Ruang jualan",
    items: [
      {
        href: "/dashboard",
        label: "Beranda",
        icon: House,
        roles: ["STAFF"],
        mobile: true,
      },
      {
        href: "/shift",
        label: "Jualan",
        icon: ShoppingBasket,
        roles: ["STAFF"],
        mobile: true,
        match: (p) => p === "/shift" || p.startsWith("/shift/"),
      },
      {
        href: "/riwayat",
        label: "Riwayat shift",
        shortLabel: "Riwayat",
        icon: History,
        roles: ["STAFF"],
        mobile: true,
        match: (p) => p.startsWith("/riwayat") || p.startsWith("/shifts"),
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
        roles: ["ADMIN"],
        mobile: true,
        match: (p) => p === "/admin",
      },
      {
        href: "/admin/laporan",
        label: "Laporan penjualan",
        shortLabel: "Laporan",
        icon: ChartNoAxesColumnIncreasing,
        roles: ["ADMIN"],
        mobile: true,
        match: (p) => p.startsWith("/admin/laporan") || p.startsWith("/shifts"),
        carryParams: REPORT_FILTER_PARAMS,
        children: [
          {
            href: "/admin/laporan",
            label: "Ikhtisar",
            icon: ChartNoAxesColumnIncreasing,
            roles: ["ADMIN"],
            match: (p) => p === "/admin/laporan",
          },
          {
            href: "/admin/laporan/omzet",
            label: "Tren omzet",
            icon: TrendingUp,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/bulanan",
            label: "Rekap bulanan",
            icon: CalendarDays,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/cabang",
            label: "Performa cabang",
            icon: Store,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/shift",
            label: "Riwayat shift",
            icon: CalendarRange,
            roles: ["ADMIN"],
            match: (p) => p.startsWith("/admin/laporan/shift") || p.startsWith("/shifts"),
          },
          {
            href: "/admin/laporan/pembayaran",
            label: "Pembayaran",
            icon: WalletCards,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/kas",
            label: "Kas & setoran",
            icon: Coins,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/pengeluaran",
            label: "Pengeluaran",
            icon: Wallet,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/produk",
            label: "Produk terjual",
            icon: Cookie,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/stok",
            label: "Stok & sisa",
            icon: Boxes,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/staff",
            label: "Kinerja staff",
            icon: UserRound,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/laporan/transaksi",
            label: "Transaksi",
            icon: ReceiptText,
            roles: ["ADMIN"],
          },
        ],
      },
      {
        href: "/admin/keuangan",
        label: "Keuangan",
        icon: Landmark,
        roles: ["ADMIN"],
        match: (p) => p.startsWith("/admin/keuangan"),
        carryParams: ["from", "to", "branchId"],
        children: [
          {
            href: "/admin/keuangan",
            label: "Laba rugi kasar",
            icon: ChartNoAxesColumnIncreasing,
            roles: ["ADMIN"],
            match: (p) => p === "/admin/keuangan",
          },
          {
            href: "/admin/keuangan/buku-kas",
            label: "Buku kas umum",
            icon: Wallet,
            roles: ["ADMIN"],
          },
          {
            href: "/admin/keuangan/arus-kas",
            label: "Arus kas",
            icon: Coins,
            roles: ["ADMIN"],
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
        label: "Pengeluaran",
        icon: ClipboardCheck,
        roles: ["ADMIN"],
      },
      {
        href: "/admin/persetujuan/qris",
        label: "Rekonsiliasi QRIS",
        icon: QrCode,
        roles: ["ADMIN"],
      },
      {
        href: "/admin/persetujuan/setoran",
        label: "Setoran shift",
        icon: Coins,
        roles: ["ADMIN"],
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
        roles: ["ADMIN"],
        mobile: true,
      },
      {
        href: "/admin/cabang",
        label: "Cabang",
        icon: Store,
        roles: ["ADMIN"],
      },
      {
        href: "/admin/staff",
        label: "Staff",
        icon: UsersRound,
        roles: ["ADMIN"],
      },
      {
        href: "/admin/kategori-pengeluaran",
        label: "Kategori pengeluaran",
        icon: Tags,
        roles: ["ADMIN"],
      },
    ],
  },

  {
    id: "sistem",
    label: "Sistem",
    items: [
      {
        href: "/admin/audit",
        label: "Audit log",
        icon: ShieldCheck,
        roles: ["ADMIN"],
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
        roles: ["ADMIN", "STAFF"],
        mobile: true,
        match: (p) => p === "/profil",
      },
    ],
  },
];

export function navForRole(role: Role): NavGroup[] {
  return navGroups
    .map((group) => ({
      ...group,
      items: group.items
        .filter((item) => item.roles.includes(role))
        .map((item) =>
          item.children
            ? {
                ...item,
                children: item.children.filter((child) =>
                  child.roles.includes(role),
                ),
              }
            : item,
        ),
    }))
    .filter((group) => group.items.length > 0);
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
