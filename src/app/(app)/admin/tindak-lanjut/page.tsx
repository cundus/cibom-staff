import type { Metadata } from "next";
import { FollowUpList } from "./follow-up-list";
import { requireAnyPermission } from "@/lib/auth";
import { NAV_BADGE_PERMISSIONS } from "@/lib/nav-badges";
import { getPendingNavBadges } from "@/queries/nav-badges";

export const metadata: Metadata = {
  title: "Perlu Tindak Lanjut",
};

export default async function FollowUpPage() {
  const user = await requireAnyPermission(NAV_BADGE_PERMISSIONS);
  const initialBadges = await getPendingNavBadges(user.role, user.permissions);

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div>
        <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
          <span className="size-1.5 rounded-full bg-brand" />
          Utama
        </div>
        <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
          Perlu Tindak Lanjut
        </h1>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Semua permintaan dan persetujuan yang menunggu tindakan Anda.
        </p>
      </div>

      <FollowUpList initialBadges={initialBadges} />
    </div>
  );
}
