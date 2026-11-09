"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { LucideIcon } from "lucide-react";
import {
  ChartNoAxesColumnIncreasing,
  Cookie,
  History,
  House,
  LayoutDashboard,
  ShoppingBasket,
  Store,
  UserRound,
  UsersRound,
} from "lucide-react";
import { Logo } from "@/components/logo";
import { LogoutButton } from "@/components/logout-button";
import { Avatar } from "@/components/ui/avatar";
import { cn, formatDate } from "@/lib/format";

export type ShellUser = {
  id: string;
  name: string;
  username: string;
  role: "ADMIN" | "STAFF";
};

type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  match?: (pathname: string) => boolean;
};

const staffNav: NavItem[] = [
  { href: "/dashboard", label: "Beranda", icon: House },
  {
    href: "/shift",
    label: "Jualan",
    icon: ShoppingBasket,
    match: (pathname) =>
      pathname === "/shift" || pathname.startsWith("/shift/"),
  },
  {
    href: "/riwayat",
    label: "Riwayat",
    icon: History,
    match: (pathname) =>
      pathname.startsWith("/riwayat") || pathname.startsWith("/shifts"),
  },
];

const adminNav: NavItem[] = [
  {
    href: "/admin",
    label: "Ringkasan",
    shortLabel: "Home",
    icon: LayoutDashboard,
    match: (pathname) => pathname === "/admin",
  },
  {
    href: "/admin/laporan",
    label: "Laporan",
    icon: ChartNoAxesColumnIncreasing,
    match: (pathname) =>
      pathname.startsWith("/admin/laporan") || pathname.startsWith("/shifts"),
  },
  {
    href: "/admin/staff",
    label: "Staff",
    shortLabel: "Staff",
    icon: UsersRound,
  },
  {
    href: "/admin/cabang",
    label: "Cabang",
    icon: Store,
  },
  {
    href: "/admin/produk",
    label: "Produk",
    icon: Cookie,
  },
];

function isActive(item: NavItem, pathname: string) {
  if (item.match) return item.match(pathname);
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

export function AppShell({
  user,
  children,
}: {
  user: ShellUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const isStaff = user.role === "STAFF";
  const nav = isStaff ? staffNav : adminNav;
  const focusedFlow =
    pathname === "/shift" || pathname.startsWith("/shift/");
  const isAdmin = user.role === "ADMIN";

  return (
    <div className="min-h-dvh bg-canvas">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col overflow-hidden bg-espresso px-4 pt-7 pb-4 text-white lg:flex">
        <div className="absolute -top-16 -right-20 size-56 rounded-full bg-brand/20 blur-2xl" />
        <div className="relative px-2">
          <Logo variant="light" showTagline />
        </div>

        <nav className="relative mt-8 flex-1 space-y-1.5 overflow-y-auto">
          <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.16em] text-white/35 uppercase">
            {isAdmin ? "Workspace admin" : "Ruang jualan"}
          </p>
          {nav.map((item) => {
            const active = isActive(item, pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                  active
                    ? "bg-sun text-espresso shadow-[0_8px_20px_-12px_rgba(255,194,71,0.9)]"
                    : "text-white/62 hover:bg-white/6 hover:text-white",
                )}
              >
                <item.icon
                  className={cn(
                    "size-[18px]",
                    active
                      ? "text-espresso"
                      : "text-white/45 group-hover:text-white/80",
                  )}
                  strokeWidth={2}
                />
                <span>{item.label}</span>
                {active ? (
                  <span className="ml-auto size-1.5 rounded-full bg-espresso/70" />
                ) : null}
              </Link>
            );
          })}

          <div className="pt-5">
            <div className="mx-3 mb-3 h-px bg-white/8" />
            <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.16em] text-white/35 uppercase">
              Akun
            </p>
            <Link
              href="/profil"
              aria-current={pathname === "/profil" ? "page" : undefined}
              className={cn(
                "group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition",
                pathname === "/profil"
                  ? "bg-sun text-espresso"
                  : "text-white/62 hover:bg-white/6 hover:text-white",
              )}
            >
              <UserRound className="size-[18px]" strokeWidth={2} />
              Profil saya
            </Link>
          </div>
        </nav>

        <div className="relative mt-4 rounded-2xl border border-white/10 bg-white/[0.055] p-3">
          <div className="flex items-center gap-2.5">
            <Avatar name={user.name} size="sm" tone="light" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] leading-tight font-semibold text-white">
                {user.name}
              </p>
              <p className="mt-0.5 text-[11px] text-white/45">
                {isAdmin ? "Admin CIBOM" : `@${user.username}`}
              </p>
            </div>
            <LogoutButton
              showLabel={false}
              className="grid size-8 place-items-center text-white/45 hover:bg-white/10 hover:text-white"
            />
          </div>
        </div>
      </aside>

      <div className="flex min-h-dvh flex-col lg:pl-[264px]">
        {/* Mobile top bar */}
        {!focusedFlow ? (
          <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/92 backdrop-blur-md lg:hidden">
            <div className="flex h-[62px] items-center justify-between px-4">
              <Logo compact markClassName="size-8 rounded-[11px]" />
              <div className="flex items-center gap-2">
                <span className="hidden rounded-full border border-line bg-white px-2.5 py-1 text-[10px] font-semibold text-muted min-[390px]:inline">
                  {formatDate(new Date(), {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  })}
                </span>
                <Link
                  href="/profil"
                  aria-label="Buka profil"
                  className="rounded-full ring-brand/20 transition focus-visible:ring-2"
                >
                  <Avatar
                    name={user.name}
                    size="sm"
                    tone={isAdmin ? "dark" : "brand"}
                  />
                </Link>
              </div>
            </div>
          </header>
        ) : null}

        <main
          className={cn(
            "mx-auto w-full flex-1",
            focusedFlow
              ? "max-w-[1320px]"
              : "max-w-[1280px] px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12",
          )}
        >
          {children}
        </main>

        {!focusedFlow ? (
          <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line/80 bg-white/95 pt-1.5 backdrop-blur-xl lg:hidden">
            <div
              className={cn(
                "mx-auto grid max-w-md",
                isStaff ? "grid-cols-4" : "grid-cols-5",
              )}
            >
              {nav.map((item) => {
                const active = isActive(item, pathname);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "relative flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold transition",
                      active ? "text-brand" : "text-[#968273]",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-7 min-w-11 place-items-center rounded-full transition",
                        active && "bg-brand-soft",
                      )}
                    >
                      <item.icon className="size-[19px]" strokeWidth={2.1} />
                    </span>
                    <span>{item.shortLabel ?? item.label}</span>
                  </Link>
                );
              })}
              {isStaff ? (
                <Link
                  href="/profil"
                  aria-current={pathname === "/profil" ? "page" : undefined}
                  className={cn(
                    "relative flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold transition",
                    pathname === "/profil" ? "text-brand" : "text-[#968273]",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-7 min-w-11 place-items-center rounded-full transition",
                      pathname === "/profil" && "bg-brand-soft",
                    )}
                  >
                    <UserRound className="size-[19px]" strokeWidth={2.1} />
                  </span>
                  <span>Akun</span>
                </Link>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>
    </div>
  );
}
