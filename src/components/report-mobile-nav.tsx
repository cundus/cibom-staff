"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { isNavActive, navGroups } from "@/lib/navigation";
import { cn } from "@/lib/utils";

/** Sub-menu laporan, diambil dari `navGroups` agar sama dengan sidebar. */
const reportNav =
  navGroups
    .flatMap((group) => group.items)
    .find((item) => item.href === "/admin/laporan")?.children ?? [];

/**
 * Pindah antar halaman laporan di layar kecil. Di desktop navigasi yang sama
 * ada di sidebar, jadi bagian ini disembunyikan mulai `lg`.
 *
 * - Menempel di bawah top bar mobile (62px) saat halaman di-scroll.
 * - Chip aktif otomatis digeser ke tengah.
 * - Tepi kiri/kanan memudar bila masih ada chip di arah itu.
 */
export function ReportMobileNav({
  pathname,
  query,
}: {
  pathname: string;
  query: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right },
    );
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const active = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (active) {
      // Atur scrollLeft langsung (bukan scrollIntoView) agar halaman tidak ikut
      // bergulir secara vertikal.
      el.scrollLeft =
        active.offsetLeft - (el.clientWidth - active.offsetWidth) / 2;
    }
    updateEdges();
    window.addEventListener("resize", updateEdges);
    return () => window.removeEventListener("resize", updateEdges);
  }, [pathname, updateEdges]);

  const mask = [
    edges.left ? "transparent 0, black 28px" : "black 0",
    edges.right ? "black calc(100% - 28px), transparent 100%" : "black 100%",
  ].join(", ");

  return (
    <nav
      aria-label="Bagian laporan"
      className="sticky top-[62px] z-20 -mx-4 -mt-5 border-b border-line/70 bg-canvas/92 py-2 backdrop-blur-md sm:-mx-6 lg:hidden"
    >
      <div
        ref={scrollerRef}
        onScroll={updateEdges}
        className="flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden"
        style={{
          maskImage: `linear-gradient(to right, ${mask})`,
          WebkitMaskImage: `linear-gradient(to right, ${mask})`,
        }}
      >
        {reportNav.map((item) => {
          const active = isNavActive(item, pathname);
          return (
            <Link
              key={item.href}
              href={`${item.href}?${query}`}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition",
                active
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:text-ink",
              )}
            >
              <item.icon className="size-3.5" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
