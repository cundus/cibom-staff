"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Menu } from "lucide-react";
import { Logo } from "@/components/logo";
import { LogoutButton } from "@/components/logout-button";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import { cn, formatDate } from "@/lib/format";
import {
  hrefWithParams,
  isNavActive,
  mobileNav,
  navForRole,
  type NavItem,
  type Role,
} from "@/lib/navigation";

export type ShellUser = {
  id: string;
  name: string;
  username: string;
  role: Role;
};

/**
 * Href item navigasi beserta filter yang dibawa (`carryParams` milik induk).
 * `useSearchParams` dibungkus Suspense agar aman bila route diprerender;
 * fallback-nya link tanpa filter.
 */
function NavHref({
  item,
  parent,
  children,
}: {
  item: NavItem;
  parent?: NavItem;
  children: (href: string) => React.ReactNode;
}) {
  return (
    <Suspense fallback={children(item.href)}>
      <NavHrefWithParams item={item} parent={parent}>
        {children}
      </NavHrefWithParams>
    </Suspense>
  );
}

function NavHrefWithParams({
  item,
  parent,
  children,
}: {
  item: NavItem;
  parent?: NavItem;
  children: (href: string) => React.ReactNode;
}) {
  const searchParams = useSearchParams();
  const carry = parent?.carryParams ?? item.carryParams;
  return children(hrefWithParams(item.href, carry, searchParams));
}

const mobileTabClass =
  "relative flex flex-col items-center gap-1 py-1.5 text-[10px] font-semibold transition";

export function AppShell({
  user,
  children,
}: {
  user: ShellUser;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const isAdmin = user.role === "ADMIN";
  const groups = navForRole(user.role);
  const { primary: mobileItems, needsMenu } = mobileNav(groups);
  const mobileCols = mobileItems.length + (needsMenu ? 1 : 0);
  const menuActive =
    needsMenu &&
    groups.some((group) =>
      group.items.some(
        (item) => !mobileItems.includes(item) && isNavActive(item, pathname),
      ),
    );
  // Sheet "Menu" menampilkan sub-menu sebagai grup tersendiri di bawah grup induknya.
  const sheetGroups = groups.flatMap((group) => [
    { id: group.id, label: group.label, items: group.items, parent: undefined as NavItem | undefined },
    ...group.items
      .filter((item) => item.children?.length)
      .map((item) => ({
        id: `${group.id}:${item.href}`,
        label: item.label,
        items: item.children!,
        parent: item as NavItem | undefined,
      })),
  ]);
  const focusedFlow =
    pathname === "/shift" || pathname.startsWith("/shift/");

  return (
    <div className="min-h-dvh bg-canvas">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[264px] flex-col overflow-hidden bg-espresso px-4 pt-7 pb-4 text-white lg:flex">
        <div className="absolute -top-16 -right-20 size-56 rounded-full bg-brand/20 blur-2xl" />
        <div className="relative px-2">
          <Logo variant="light" showTagline />
        </div>

        <nav className="relative mt-8 flex-1 space-y-4 overflow-y-auto">
          {groups.map((group, index) => (
            <div key={group.id}>
              {index > 0 ? (
                <div className="mx-3 mb-4 h-px bg-white/8" />
              ) : null}
              <p className="mb-2 px-3 text-[10px] font-bold tracking-[0.16em] text-white/35 uppercase">
                {group.label}
              </p>
              <div className="space-y-1.5">
                {group.items.map((item) => {
                  const active = isNavActive(item, pathname);
                  const childActive = item.children?.some((child) =>
                    isNavActive(child, pathname),
                  );
                  return (
                    <div key={item.href}>
                    <Link
                      href={item.href}
                      aria-current={active && !childActive ? "page" : undefined}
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
                    {item.children && active ? (
                      <div className="mt-1.5 ml-[21px] space-y-0.5 border-l border-white/10 pl-3">
                        {item.children.map((child) => {
                          const current = isNavActive(child, pathname);
                          return (
                            <NavHref key={child.href} item={child} parent={item}>
                              {(href) => (
                                <Link
                                  href={href}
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
                                </Link>
                              )}
                            </NavHref>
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
                <span className="hidden rounded-full border border-line bg-white px-2.5 py-1 text-[10px] font-semibold text-muted-foreground min-[390px]:inline">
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
              className="mx-auto grid max-w-md"
              style={{
                gridTemplateColumns: `repeat(${mobileCols}, minmax(0, 1fr))`,
              }}
            >
              {mobileItems.map((item) => {
                const active = isNavActive(item, pathname);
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
                      "grid h-7 min-w-11 place-items-center rounded-full transition",
                      menuActive && "bg-brand-soft",
                    )}
                  >
                    <Menu className="size-[19px]" strokeWidth={2.1} />
                  </span>
                  <span>Menu</span>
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
            {sheetGroups.map((group) => (
              <div key={group.id}>
                <p className="mb-2 text-[10px] font-bold tracking-[0.16em] text-muted-foreground uppercase">
                  {group.label}
                </p>
                <div className="grid grid-cols-3 gap-2">
                  {group.items.map((item) => {
                    const active =
                      isNavActive(item, pathname) &&
                      (group.parent !== undefined ||
                        !item.children?.some((child) =>
                          isNavActive(child, pathname),
                        ));
                    return (
                      <NavHref key={item.href} item={item} parent={group.parent}>
                        {(href) => (
                          <Link
                            href={href}
                            onClick={() => setMenuOpen(false)}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-center text-[11px] font-semibold transition",
                              active
                                ? "border-brand/30 bg-brand-soft text-brand"
                                : "border-line text-ink hover:bg-[#f3e9de]",
                            )}
                          >
                            <item.icon className="size-5" strokeWidth={2} />
                            {item.label}
                          </Link>
                        )}
                      </NavHref>
                    );
                  })}
                </div>
              </div>
            ))}
            <LogoutButton className="w-full justify-center border border-line px-3 py-2.5 text-ink hover:bg-[#f3e9de]" />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
