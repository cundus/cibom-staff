"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import {
  ChevronDown,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { Logo, LogoMark } from "@/components/logo";
import { LogoutButton } from "@/components/logout-button";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNavBadges } from "@/components/use-nav-badges";
import { cn } from "@/lib/format";
import {
  FOLLOW_UP_HREF,
  BADGE_POLL_PERMISSIONS,
  formatBadgeCount,
  sumPendingBadges,
} from "@/lib/nav-badges";
import {
  getMobileNavForRole,
  getNavForRole,
  hrefWithParams,
  isNavActive,
  type NavGroup,
  type NavItem,
  type Role,
} from "@/lib/navigation";
import {
  ROLE_LABELS,
  hasAnyPermission,
  hasPermission,
  type Permission,
} from "@/lib/permissions";
import {
  playNotificationSound,
  unlockNotificationSound,
} from "@/lib/notification-sound";
import { syncPush } from "@/lib/push-client";

export type ShellUser = {
  id: string;
  name: string;
  username: string;
  role: Role;
  /** Permission efektif dari database; menentukan menu yang tampil. */
  permissions: readonly Permission[];
};

const mobileTabClass =
  "relative flex flex-col items-center gap-1 px-1 py-2 text-xs font-semibold transition";

/** Preferensi sidebar desktop (hanya dipakai di `lg` ke atas). */
const SIDEBAR_COLLAPSED_KEY = "cibom.sidebar.collapsed";
const SIDEBAR_EXPANDED_KEY = "cibom.sidebar.expanded";

const sidebarToggleClass =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-xl text-white/55 transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-sun/60 focus-visible:outline-none";

const railItemClass =
  "group relative flex size-11 items-center justify-center rounded-xl transition focus-visible:ring-2 focus-visible:ring-sun/60 focus-visible:outline-none";

/** Pill badge kontras untuk sidebar terbuka & sheet Menu mobile. */
function NavBadge({ count }: { count: number }) {
  const label = formatBadgeCount(count);
  if (!label) return null;
  return (
    <span
      aria-label={`${count} menunggu tindakan`}
      className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-brand px-1.5 py-0.5 text-xs leading-none font-bold text-white"
    >
      {label}
    </span>
  );
}

/** Badge ringkas di sudut ikon sidebar ciut (icon rail). */
function RailBadge({ count }: { count: number }) {
  const label = formatBadgeCount(count);
  if (!label) return null;
  return (
    <span
      aria-label={`${count} menunggu tindakan`}
      className="absolute -top-1 -right-1 inline-flex min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-xs leading-[18px] font-bold text-white shadow-[0_2px_6px_rgba(43,27,18,0.35)]"
    >
      {label}
    </span>
  );
}

/** Label tooltip rail yang ikut menampilkan jumlah antrian. */
function tooltipLabel(label: string, count: number) {
  return count > 0 ? `${label} (${count})` : label;
}

type SidebarPreferences = {
  collapsed: boolean;
  expandedMenus: Record<string, boolean>;
};

/** Snapshot server & first paint: sidebar terbuka, sub-menu default tertutup. */
const defaultSidebarPreferences: SidebarPreferences = {
  collapsed: false,
  expandedMenus: {},
};

let cachedSidebarPreferences: SidebarPreferences | null = null;
const sidebarPreferenceListeners = new Set<() => void>();

function sidebarPreferencesEqual(
  a: SidebarPreferences,
  b: SidebarPreferences,
) {
  if (a.collapsed !== b.collapsed) return false;
  const aKeys = Object.keys(a.expandedMenus);
  const bKeys = Object.keys(b.expandedMenus);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((key) => a.expandedMenus[key] === b.expandedMenus[key]);
}

function readSidebarPreferences(): SidebarPreferences {
  if (typeof window === "undefined") return defaultSidebarPreferences;

  let collapsed = false;
  let expandedMenus: Record<string, boolean> = {};
  try {
    collapsed =
      window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "true";
    const storedExpanded = window.localStorage.getItem(SIDEBAR_EXPANDED_KEY);
    if (storedExpanded) {
      const parsed: unknown = JSON.parse(storedExpanded);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        expandedMenus = parsed as Record<string, boolean>;
      }
    }
  } catch {
    // localStorage bisa tidak tersedia (mis. mode privat); pakai default.
  }

  const next = { collapsed, expandedMenus };
  if (
    cachedSidebarPreferences &&
    sidebarPreferencesEqual(cachedSidebarPreferences, next)
  ) {
    return cachedSidebarPreferences;
  }
  cachedSidebarPreferences = next;
  return next;
}

function getSidebarServerSnapshot() {
  return defaultSidebarPreferences;
}

function subscribeSidebarPreferences(listener: () => void) {
  sidebarPreferenceListeners.add(listener);
  const handleStorage = (event: StorageEvent) => {
    if (
      event.key === SIDEBAR_COLLAPSED_KEY ||
      event.key === SIDEBAR_EXPANDED_KEY
    ) {
      cachedSidebarPreferences = null;
      listener();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => {
    sidebarPreferenceListeners.delete(listener);
    window.removeEventListener("storage", handleStorage);
  };
}

function emitSidebarPreferenceChange() {
  cachedSidebarPreferences = null;
  for (const listener of sidebarPreferenceListeners) listener();
}

function writeSidebarCollapsed(next: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));
  } catch {
    // Abaikan kegagalan penyimpanan preferensi.
  }
  emitSidebarPreferenceChange();
}

function toggleSidebarPreference() {
  writeSidebarCollapsed(!readSidebarPreferences().collapsed);
}

function writeSidebarMenu(href: string, nextExpanded: boolean) {
  const next = {
    ...readSidebarPreferences().expandedMenus,
    [href]: nextExpanded,
  };
  try {
    window.localStorage.setItem(SIDEBAR_EXPANDED_KEY, JSON.stringify(next));
  } catch {
    // Abaikan kegagalan penyimpanan preferensi.
  }
  emitSidebarPreferenceChange();
}

export function AppShell({
  user,
  todayLabel,
  navBadges: initialNavBadges,
  children,
}: {
  user: ShellUser;
  /** Tanggal hari ini (WIB), diformat di server agar SSR dan klien identik. */
  todayLabel: string;
  /** Jumlah antrian per href menu (hanya key dengan nilai > 0). */
  navBadges?: Record<string, number>;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Aman tanpa <Suspense>: layout (app) selalu dinamis (membaca cookie sesi),
  // jadi tidak pernah diprerender statis.
  const searchParams = useSearchParams();
  /** Href sub-menu beserta filter yang dibawa (`carryParams` milik induk). */
  const navHref = (item: NavItem, parent?: NavItem) =>
    hrefWithParams(item.href, parent?.carryParams ?? item.carryParams, searchParams);
  const [menuOpen, setMenuOpen] = useState(false);
  // Snapshot server/first paint selalu default (sidebar terbuka) sehingga bebas
  // hydration mismatch; React lalu membaca preferensi asli dari localStorage.
  const { collapsed, expandedMenus } = useSyncExternalStore(
    subscribeSidebarPreferences,
    readSidebarPreferences,
    getSidebarServerSnapshot,
  );
  const roleLabel = ROLE_LABELS[user.role];
  const isAdmin = hasPermission(
    user.role,
    "admin:dashboard",
    user.permissions,
  );
  const navBadges = useNavBadges(
    initialNavBadges,
    hasAnyPermission(user.role, BADGE_POLL_PERMISSIONS, user.permissions),
  );
  const groups = getNavForRole(user.role, user.permissions);
  const rawBadgeCount = (href: string) => {
    const value = navBadges?.[href];
    return typeof value === "number" && Number.isFinite(value) && value > 0
      ? Math.trunc(value)
      : 0;
  };
  const totalPendingBadges = sumPendingBadges(navBadges);
  const badgeCount = (href: string) =>
    href === FOLLOW_UP_HREF ? totalPendingBadges : rawBadgeCount(href);
  /** Badge item = milik sendiri + seluruh sub-menu (untuk parent collapsed). */
  const badgeCountForItem = (item: NavItem) =>
    badgeCount(item.href) +
    (item.children?.reduce(
      (sum, child) => sum + badgeCount(child.href),
      0,
    ) ?? 0);
  const badgeCountForGroup = (group: NavGroup) =>
    group.items.reduce((sum, item) => sum + badgeCountForItem(item), 0);
  /**
   * Total antrian yang tampil di sheet Menu (termasuk sub-menu). Memakai badge
   * mentah dan mengabaikan item gabungan agar tidak terhitung dua kali.
   */
  const menuBadgeTotal = groups.reduce(
    (sum, group) =>
      sum +
      group.items.reduce(
        (itemSum, item) =>
          itemSum +
          (item.href === FOLLOW_UP_HREF ? 0 : rawBadgeCount(item.href)) +
          (item.children?.reduce(
            (childSum, child) => childSum + rawBadgeCount(child.href),
            0,
          ) ?? 0),
        0,
      ),
    0,
  );
  const { primary: mobileItems, needsMenu } = getMobileNavForRole(
    user.role,
    user.permissions,
  );
  const mobileCols = mobileItems.length + (needsMenu ? 1 : 0);
  const menuActive =
    needsMenu &&
    groups.some((group) =>
      group.items.some(
        (item) => !mobileItems.includes(item) && isNavActive(item, pathname),
      ),
    );
  // Sub-menu sheet mobile: default tertutup, kecuali salah satu anaknya aktif.
  const [openSheetMenus, setOpenSheetMenus] = useState<Record<string, boolean>>(
    {},
  );
  const isSheetMenuOpen = (item: NavItem) =>
    openSheetMenus[item.href] ??
    Boolean(item.children?.some((child) => isNavActive(child, pathname)));
  const focusedFlow =
    pathname === "/shift" || pathname.startsWith("/shift/");

  // Pastikan notifikasi di perangkat ini milik akun yang sedang login.
  useEffect(() => {
    syncPush().catch(() => {});
  }, [user.id]);

  // Suara notifikasi custom global saat aplikasi sedang terbuka.
  useEffect(() => {
    const cleanupUnlock = unlockNotificationSound();

    function handleMessage(event: MessageEvent) {
      const data = event.data as unknown;
      const isRefresh = data === "refresh-badges";
      const isPush =
        typeof data === "object" &&
        data !== null &&
        (data as { type?: unknown }).type === "push-received";
      if (!isRefresh && !isPush) return;

      playNotificationSound();
    }

    navigator.serviceWorker?.addEventListener("message", handleMessage);
    return () => {
      cleanupUnlock();
      navigator.serviceWorker?.removeEventListener("message", handleMessage);
    };
  }, []);

  // Shortcut Ctrl+B / Cmd+B untuk toggle sidebar desktop.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() !== "b") return;

      const target = event.target;
      if (target instanceof HTMLElement) {
        if (target.isContentEditable) return;
        if (
          target.closest(
            "input, textarea, select, [contenteditable='true'], [contenteditable='']",
          )
        ) {
          return;
        }
      }

      event.preventDefault();
      toggleSidebarPreference();
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function toggleCollapsed() {
    toggleSidebarPreference();
  }

  function toggleMenu(href: string, nextExpanded: boolean) {
    writeSidebarMenu(href, nextExpanded);
  }

  return (
    <div className="min-h-dvh bg-canvas">
      {/* Desktop sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 hidden flex-col overflow-hidden bg-espresso pt-7 pb-4 text-white transition-[width] duration-200 lg:flex",
          collapsed ? "w-[76px] px-2" : "w-[264px] px-4",
        )}
      >
        <div className="pointer-events-none absolute -top-16 -right-20 size-56 rounded-full bg-brand/20 blur-2xl" />

        {collapsed ? (
          <div className="relative flex flex-col items-center gap-3">
            <LogoMark />
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Bentangkan sidebar"
              aria-expanded={false}
              aria-controls="app-sidebar-nav"
              title="Bentangkan sidebar (Ctrl+B)"
              className={sidebarToggleClass}
            >
              <PanelLeftOpen className="size-[18px]" />
            </button>
          </div>
        ) : (
          <div className="relative flex items-center justify-between gap-2 px-2">
            <Logo variant="light" showTagline />
            <button
              type="button"
              onClick={toggleCollapsed}
              aria-label="Ciutkan sidebar"
              aria-expanded
              aria-controls="app-sidebar-nav"
              title="Ciutkan sidebar (Ctrl+B)"
              className={sidebarToggleClass}
            >
              <PanelLeftClose className="size-[18px]" />
            </button>
          </div>
        )}

        <nav
          id="app-sidebar-nav"
          className={cn(
            "relative mt-8 flex-1 overflow-y-auto",
            collapsed ? "space-y-3" : "space-y-4",
          )}
        >
          {groups.map((group, index) => (
            <div key={group.id}>
              {index > 0 ? (
                <div
                  className={cn(
                    "h-px bg-white/8",
                    collapsed ? "mx-auto mb-3 w-8" : "mx-3 mb-4",
                  )}
                />
              ) : null}
              <div
                className={cn(
                  "mb-2 flex items-center gap-2 px-3",
                  collapsed && "sr-only",
                )}
              >
                <p className="text-xs font-bold tracking-[0.16em] text-white/35 uppercase">
                  {group.label}
                </p>
                {badgeCountForGroup(group) > 0 ? (
                  <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-brand/90 px-1.5 py-0.5 text-xs leading-none font-bold text-white">
                    {formatBadgeCount(badgeCountForGroup(group))}
                  </span>
                ) : null}
              </div>
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const active = isNavActive(item, pathname);
                  const hasChildren = Boolean(item.children?.length);
                  const childActive =
                    item.children?.some((child) =>
                      isNavActive(child, pathname),
                    ) ?? false;

                  /* ---- Mode icon rail (sidebar ciut) ---- */
                  if (collapsed) {
                    const itemTone =
                      active || childActive
                        ? "bg-sun text-espresso shadow-[0_8px_20px_-12px_rgba(255,194,71,0.9)]"
                        : "text-white/62 hover:bg-white/6 hover:text-white";
                    const icon = (
                      <item.icon
                        className={cn(
                          "size-[19px]",
                          active || childActive
                            ? "text-espresso"
                            : "text-white/45 group-hover:text-white/80",
                        )}
                        strokeWidth={2}
                      />
                    );

                    if (hasChildren) {
                      return (
                        <div key={item.href} className="flex justify-center">
                          <Popover>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <PopoverTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label={tooltipLabel(
                                      item.label,
                                      badgeCountForItem(item),
                                    )}
                                    aria-haspopup="menu"
                                    className={cn(railItemClass, itemTone)}
                                  >
                                    {icon}
                                    {badgeCountForItem(item) > 0 ? (
                                      <RailBadge
                                        count={badgeCountForItem(item)}
                                      />
                                    ) : (
                                      <span
                                        className={cn(
                                          "absolute top-1.5 right-1.5 size-1.5 rounded-full",
                                          active || childActive
                                            ? "bg-espresso/45"
                                            : "bg-sun",
                                        )}
                                      />
                                    )}
                                  </button>
                                </PopoverTrigger>
                              </TooltipTrigger>
                              <TooltipContent side="right" sideOffset={10}>
                                {tooltipLabel(
                                  item.label,
                                  badgeCountForItem(item),
                                )}
                              </TooltipContent>
                            </Tooltip>
                            <PopoverContent
                              side="right"
                              align="start"
                              sideOffset={10}
                              className="w-60 border border-white/10 bg-espresso p-2 text-white shadow-float"
                            >
                              <p className="px-2 pt-1 pb-2 text-xs font-bold tracking-[0.16em] text-white/40 uppercase">
                                {item.label}
                              </p>
                              <div className="space-y-0.5">
                                {item.children!.map((child) => {
                                  const current = isNavActive(child, pathname);
                                  return (
                                    <PopoverClose asChild key={child.href}>
                                      <Link
                                        href={navHref(child, item)}
                                        aria-current={
                                          current ? "page" : undefined
                                        }
                                        className={cn(
                                          "flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition",
                                          current
                                            ? "bg-white/10 text-white"
                                            : "text-white/60 hover:bg-white/6 hover:text-white",
                                        )}
                                      >
                                        <child.icon
                                          className={cn(
                                            "size-[15px] shrink-0",
                                            current
                                              ? "text-sun"
                                              : "text-white/35",
                                          )}
                                          strokeWidth={2}
                                        />
                                        <span className="truncate">
                                          {child.label}
                                        </span>
                                        <NavBadge
                                          count={badgeCount(child.href)}
                                        />
                                      </Link>
                                    </PopoverClose>
                                  );
                                })}
                              </div>
                            </PopoverContent>
                          </Popover>
                        </div>
                      );
                    }

                    return (
                      <div key={item.href} className="flex justify-center">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Link
                              href={item.href}
                              aria-label={tooltipLabel(
                                item.label,
                                badgeCount(item.href),
                              )}
                              aria-current={active ? "page" : undefined}
                              className={cn(railItemClass, itemTone)}
                            >
                              {icon}
                              <RailBadge count={badgeCount(item.href)} />
                            </Link>
                          </TooltipTrigger>
                          <TooltipContent side="right" sideOffset={10}>
                            {tooltipLabel(item.label, badgeCount(item.href))}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    );
                  }

                  /* ---- Mode sidebar terbuka ---- */
                  const storedExpanded = expandedMenus[item.href];
                  // Default tertutup bila belum ada preferensi; grup yang sedang
                  // aktif dibuka otomatis. Setelah user toggle, preferensi
                  // `expandedMenus` selalu menang agar bisa ditutup kembali.
                  const submenuOpen =
                    storedExpanded !== undefined
                      ? storedExpanded
                      : Boolean(childActive);
                  const submenuId = `sidebar-submenu-${item.href.replace(
                    /\//g,
                    "-",
                  )}`;
                  const rowTone = cn(
                    "group flex items-center rounded-xl transition",
                    active
                      ? "bg-sun text-espresso shadow-[0_8px_20px_-12px_rgba(255,194,71,0.9)]"
                      : "text-white/62 hover:bg-white/6 hover:text-white",
                  );

                  return (
                    <div key={item.href}>
                      {hasChildren ? (
                        <button
                          type="button"
                          onClick={() =>
                            toggleMenu(item.href, !submenuOpen)
                          }
                          aria-expanded={submenuOpen}
                          aria-controls={submenuId}
                          className={cn(
                            rowTone,
                            "w-full gap-3 px-3 py-2.5 text-left text-sm font-semibold focus-visible:ring-2 focus-visible:ring-sun/60 focus-visible:outline-none",
                          )}
                        >
                          <item.icon
                            className={cn(
                              "size-[18px] shrink-0",
                              active
                                ? "text-espresso"
                                : "text-white/45 group-hover:text-white/80",
                            )}
                            strokeWidth={2}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {item.label}
                          </span>
                          <NavBadge
                            count={
                              submenuOpen
                                ? badgeCount(item.href)
                                : badgeCountForItem(item)
                            }
                          />
                          {active && !childActive ? (
                            <span className="size-1.5 shrink-0 rounded-full bg-espresso/70" />
                          ) : null}
                          <ChevronDown
                            className={cn(
                              "size-4 shrink-0 transition-transform duration-200",
                              submenuOpen && "rotate-180",
                              active ? "text-espresso/65" : "text-white/40",
                            )}
                          />
                        </button>
                      ) : (
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            rowTone,
                            "gap-3 px-3 py-2.5 text-sm font-semibold",
                          )}
                        >
                          <item.icon
                            className={cn(
                              "size-[18px] shrink-0",
                              active
                                ? "text-espresso"
                                : "text-white/45 group-hover:text-white/80",
                            )}
                            strokeWidth={2}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {item.label}
                          </span>
                          <NavBadge count={badgeCount(item.href)} />
                          {active ? (
                            <span className="size-1.5 shrink-0 rounded-full bg-espresso/70" />
                          ) : null}
                        </Link>
                      )}
                      {hasChildren && submenuOpen ? (
                        <div
                          id={submenuId}
                          className="mt-1.5 ml-[21px] space-y-0.5 border-l border-white/10 pl-3"
                        >
                          {item.children!.map((child) => {
                            const current = isNavActive(child, pathname);
                            return (
                              <Link
                                key={child.href}
                                href={navHref(child, item)}
                                aria-current={current ? "page" : undefined}
                                className={cn(
                                  "relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition",
                                  current
                                    ? "bg-white/10 text-white"
                                    : "text-white/50 hover:bg-white/6 hover:text-white/85",
                                )}
                              >
                                {current ? (
                                  <span className="absolute top-1/2 -left-[13.5px] h-4 w-0.5 -translate-y-1/2 rounded-full bg-sun" />
                                ) : null}
                                <child.icon
                                  className={cn(
                                    "size-[15px] shrink-0",
                                    current ? "text-sun" : "text-white/35",
                                  )}
                                  strokeWidth={2}
                                />
                                <span className="truncate">{child.label}</span>
                                <NavBadge count={badgeCount(child.href)} />
                              </Link>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {collapsed ? (
          <div className="relative mt-4 flex flex-col items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.055] px-1.5 py-3">
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  href="/profil"
                  aria-label={`Profil ${user.name}`}
                  className="rounded-full focus-visible:ring-2 focus-visible:ring-sun/60 focus-visible:outline-none"
                >
                  <Avatar name={user.name} size="sm" tone="light" />
                </Link>
              </TooltipTrigger>
              <TooltipContent side="right" sideOffset={10}>
                <span className="flex flex-col">
                  <span className="font-semibold">{user.name}</span>
                  <span className="text-white/60">{roleLabel}</span>
                </span>
              </TooltipContent>
            </Tooltip>
            <LogoutButton
              showLabel={false}
              className="grid size-8 place-items-center text-white/45 hover:bg-white/10 hover:text-white"
            />
          </div>
        ) : (
          <div className="relative mt-4 rounded-2xl border border-white/10 bg-white/[0.055] p-3">
            <div className="flex items-center gap-2.5">
              <Avatar name={user.name} size="sm" tone="light" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] leading-tight font-semibold text-white">
                  {user.name}
                </p>
                <p className="mt-0.5 text-xs text-white/45">{roleLabel}</p>
              </div>
              <LogoutButton
                showLabel={false}
                className="grid size-8 place-items-center text-white/45 hover:bg-white/10 hover:text-white"
              />
            </div>
          </div>
        )}
      </aside>

      <div
        className={cn(
          "flex min-h-dvh flex-col transition-[padding] duration-200",
          collapsed ? "lg:pl-[76px]" : "lg:pl-[264px]",
        )}
      >
        {/* Mobile top bar */}
        {!focusedFlow ? (
          <header className="sticky top-0 z-30 border-b border-line/70 bg-canvas/92 backdrop-blur-md lg:hidden">
            <div className="flex h-[62px] items-center justify-between px-4">
              <Logo compact markClassName="size-8 rounded-[11px]" />
              <div className="flex items-center gap-2">
                <span className="hidden shrink-0 rounded-full border border-line bg-white px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-muted-foreground min-[360px]:inline">
                  {todayLabel}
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
              className="mx-auto grid max-w-md"
              style={{
                gridTemplateColumns: `repeat(${mobileCols}, minmax(0, 1fr))`,
              }}
            >
              {mobileItems.map((item) => {
                const active = isNavActive(item, pathname);
                const count = badgeCount(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      mobileTabClass,
                      active ? "text-brand" : "text-[#968273]",
                    )}
                  >
                    <span
                      className={cn(
                        "relative grid h-7 min-w-11 place-items-center rounded-full transition",
                        active && "bg-brand-soft",
                      )}
                    >
                      <item.icon className="size-[19px]" strokeWidth={2.1} />
                      {count > 0 ? (
                        <span
                          aria-label={`${count} antrian menunggu tindakan`}
                          className="absolute -top-1 right-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-xs leading-[18px] font-bold text-white shadow-[0_2px_6px_rgba(43,27,18,0.25)]"
                        >
                          {formatBadgeCount(count)}
                        </span>
                      ) : null}
                    </span>
                    <span className="max-w-full truncate">
                      {item.shortLabel ?? item.label}
                    </span>
                  </Link>
                );
              })}
              {needsMenu ? (
                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  aria-haspopup="dialog"
                  className={cn(
                    mobileTabClass,
                    menuActive ? "text-brand" : "text-[#968273]",
                  )}
                >
                  <span
                    className={cn(
                      "relative grid h-7 min-w-11 place-items-center rounded-full transition",
                      menuActive && "bg-brand-soft",
                    )}
                  >
                    <Menu className="size-[19px]" strokeWidth={2.1} />
                    {menuBadgeTotal > 0 ? (
                      <span
                        aria-label={`${menuBadgeTotal} antrian menunggu tindakan`}
                        className="absolute -top-1 right-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-xs leading-[18px] font-bold text-white shadow-[0_2px_6px_rgba(43,27,18,0.25)]"
                      >
                        {formatBadgeCount(menuBadgeTotal)}
                      </span>
                    ) : null}
                  </span>
                  <span>
                    Menu
                    {menuBadgeTotal > 0 ? (
                      <span className="sr-only">
                        , {menuBadgeTotal} antrian menunggu tindakan
                      </span>
                    ) : null}
                  </span>
                </button>
              ) : null}
            </div>
          </nav>
        ) : null}
      </div>

      {needsMenu ? (
        <Modal
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title="Menu"
          size="sm"
        >
          <div className="space-y-5">
            <div className="rounded-2xl border border-line bg-[#fdf7ef] p-3">
              <div className="flex items-center gap-3">
                <Link
                  href="/profil"
                  onClick={() => setMenuOpen(false)}
                  className="flex min-w-0 flex-1 items-center gap-3 rounded-xl focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                >
                  <Avatar
                    name={user.name}
                    size="md"
                    tone={isAdmin ? "dark" : "brand"}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {user.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {roleLabel}
                    </p>
                    <span className="mt-1 inline-flex text-xs font-semibold text-brand">
                      Lihat profil
                    </span>
                  </div>
                </Link>
              </div>
              <LogoutButton className="mt-3 w-full justify-center rounded-xl border border-line px-3 py-3 text-ink hover:bg-[#f3e9de]" />
            </div>

            <div className="space-y-4">
              {groups.map((group) => (
                <div key={group.id}>
                  <p className="mb-2 px-1 text-xs font-bold tracking-[0.14em] text-muted-foreground uppercase">
                    {group.label}
                  </p>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const active = isNavActive(item, pathname);
                      const hasChildren = Boolean(item.children?.length);
                      const submenuOpen = isSheetMenuOpen(item);
                      const submenuId = `sheet-submenu-${item.href.replace(
                        /\//g,
                        "-",
                      )}`;

                      if (hasChildren) {
                        return (
                          <div key={item.href}>
                            <button
                              type="button"
                              onClick={() =>
                                setOpenSheetMenus((prev) => ({
                                  ...prev,
                                  [item.href]: !submenuOpen,
                                }))
                              }
                              aria-expanded={submenuOpen}
                              aria-controls={submenuId}
                              className={cn(
                                "flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm font-semibold transition",
                                active
                                  ? "bg-brand-soft text-brand"
                                  : "text-ink hover:bg-[#f3e9de]",
                              )}
                            >
                              <item.icon
                                className="size-5 shrink-0"
                                strokeWidth={2}
                              />
                              <span className="min-w-0 flex-1 truncate">
                                {item.label}
                              </span>
                              <NavBadge
                                count={
                                  submenuOpen
                                    ? badgeCount(item.href)
                                    : badgeCountForItem(item)
                                }
                              />
                              <ChevronDown
                                className={cn(
                                  "size-4 shrink-0 transition-transform duration-200",
                                  submenuOpen && "rotate-180",
                                )}
                              />
                            </button>
                            {submenuOpen ? (
                              <div
                                id={submenuId}
                                className="mt-1 ml-5 space-y-0.5 border-l border-line pl-3"
                              >
                                {item.children!.map((child) => {
                                  const current = isNavActive(
                                    child,
                                    pathname,
                                  );
                                  return (
                                    <Link
                                      key={child.href}
                                      href={navHref(child, item)}
                                      onClick={() => setMenuOpen(false)}
                                      aria-current={
                                        current ? "page" : undefined
                                      }
                                      className={cn(
                                        "flex min-h-10 items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition",
                                        current
                                          ? "bg-brand-soft font-semibold text-brand"
                                          : "text-muted-foreground hover:bg-[#f3e9de] hover:text-ink",
                                      )}
                                    >
                                      <child.icon
                                        className="size-4 shrink-0"
                                        strokeWidth={2}
                                      />
                                      <span className="truncate">
                                        {child.label}
                                      </span>
                                      <NavBadge
                                        count={badgeCount(child.href)}
                                      />
                                    </Link>
                                  );
                                })}
                              </div>
                            ) : null}
                          </div>
                        );
                      }

                      return (
                        <Link
                          key={item.href}
                          href={navHref(item)}
                          onClick={() => setMenuOpen(false)}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold transition",
                            active
                              ? "bg-brand-soft text-brand"
                              : "text-ink hover:bg-[#f3e9de]",
                          )}
                        >
                          <item.icon
                            className="size-5 shrink-0"
                            strokeWidth={2}
                          />
                          <span className="min-w-0 flex-1 truncate">
                            {item.label}
                          </span>
                          <NavBadge count={badgeCount(item.href)} />
                          {active ? (
                            <span className="size-1.5 shrink-0 rounded-full bg-brand" />
                          ) : null}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
