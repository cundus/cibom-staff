import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/logo";
import { Badge } from "@/components/ui/badge";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { requirePermission } from "@/lib/auth";
import { getActiveShift, needsAttendanceOut } from "@/queries";
import { getCachedExpenseCategories } from "@/queries/master-cache";
import {
  hasSentOutletRequest,
  listOutletMaterials,
} from "@/queries/outlet-requests";
import { getShiftWages, listExtraWagePeople } from "@/queries/wages";
import { CloseShiftForm } from "./close-shift-form";

export const metadata: Metadata = {
  title: "Tutup shift",
};

export default async function CloseShiftPage() {
  const user = await requirePermission("shift:operate");
  const shift = await getActiveShift(user.id);
  if (!shift) redirect("/shift");
  const [askAttendance, alreadySent, materials, categories, wages, extraPeople] =
    await Promise.all([
    needsAttendanceOut(shift.id, user.id),
    hasSentOutletRequest(shift.id),
    listOutletMaterials(),
    getCachedExpenseCategories(),
    getShiftWages(shift.id),
    listExtraWagePeople(shift.id),
  ]);

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/95 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-xl items-center justify-between gap-3 px-4">
          <Link
            href="/shift/pos"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Kembali ke kasir
          </Link>
          <Logo compact className="hidden sm:inline-flex" />
          <Badge tone="warning">{shift.branch.name}</Badge>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl px-4 pt-4 pb-10">
        <CloseShiftForm
          shiftId={shift.id}
          askAttendance={askAttendance}
          expenses={shift.expenses}
          expenseCategories={categories}
          wages={wages}
          extraWagePeople={extraPeople}
          showExpenseCreator={shift.members.length > 1}
          outletMaterials={
            alreadySent
              ? null
              : filterProductsForBusinessUnit(
                  materials,
                  shift.branch.businessUnitId,
                )
          }
          activityKey={shift.activityKey}
          stock={shift.stock.map((item) => ({
            id: item.id,
            productName: item.productName,
            openingStock: item.openingStock,
            restockedQty: item.restockedQty,
            soldQty: item.soldQty,
            remaining: item.remaining,
          }))}
        />
      </main>
    </div>
  );
}
