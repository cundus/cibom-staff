"use client";

import Link from "next/link";
import { BellRing, ChevronRight, CircleCheck } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { useNavBadges } from "@/components/use-nav-badges";
import { buildFollowUpItems, sumPendingBadges } from "@/lib/nav-badges";

export function FollowUpList({
  initialBadges,
}: {
  initialBadges: Record<string, number>;
}) {
  const badges = useNavBadges(initialBadges, true);
  const items = buildFollowUpItems(badges);
  const total = sumPendingBadges(badges);

  if (items.length === 0) {
    return (
      <EmptyState
        icon={<CircleCheck className="size-6 text-leaf" />}
        title="Semua sudah beres"
        description="Tidak ada permintaan atau persetujuan yang perlu ditindak lanjuti saat ini."
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-soft text-brand-dark">
          <BellRing className="size-4" />
        </span>
        <span>
          <span className="font-bold text-ink">{total}</span> antrian menunggu
          tindakan
        </span>
      </div>

      <div className="space-y-2.5">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className="group flex items-center gap-3 rounded-2xl border border-line bg-white px-4 py-3.5 transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] sm:px-5"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft font-display text-base font-extrabold text-brand-dark">
              {item.count}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-ink sm:text-base">
                {item.count} {item.label} Perlu ditindak lanjuti
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                {item.description}
              </p>
            </div>
            <span className="flex shrink-0 items-center gap-0.5 text-xs font-bold text-brand transition group-hover:text-brand-dark">
              Tindak
              <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
