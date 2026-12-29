import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  Clock3,
  Cookie,
  Store,
} from "lucide-react";
import { ShiftExpenses } from "@/components/shift-expenses";
import { Logo } from "@/components/logo";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth";
import {
  formatTime,
  shiftDuration,
} from "@/lib/format";
import { getActiveShift, needsAttendanceOut } from "@/queries";
import {
  getCachedBranchOptions,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import {
  hasSentOutletRequest,
  listOutletMaterials,
} from "@/queries/outlet-requests";
import { CloseShiftForm } from "./close-shift-form";

export const metadata: Metadata = {
  title: "Tutup shift",
};

export default async function CloseShiftPage() {
  const user = await requirePermission("shift:operate");
  const shift = await getActiveShift(user.id);
  if (!shift) redirect("/shift");
  const [askAttendance, alreadySent, branches, products, materials] = await Promise.all([
    needsAttendanceOut(shift.id, user.id),
    hasSentOutletRequest(shift.id),
    getCachedBranchOptions(),
    getCachedProductOptions(),
    listOutletMaterials(),
  ]);
  const unitId = branches.find((branch) => branch.id === shift.branch.id)
    ?.businessUnitId;

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-canvas/95 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            href="/shift/pos"
            className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Kembali ke kasir
          </Link>
          <Logo compact className="hidden sm:inline-flex" />
          <Badge tone="warning">Mode tutup shift</Badge>
        </div>
      </header>

      <div className="mx-auto w-full max-w-5xl px-4 pt-5 pb-10 sm:px-6 lg:px-8 lg:pt-8">
        <div className="mb-6">
          <p className="text-xs font-bold tracking-[0.12em] text-brand uppercase">
            Akhir hari jualan
          </p>
          <h1 className="mt-1 font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Tutup shift & cek uang
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
            Hitung uang tunai di gerobak dan tulis apa adanya. Hasil cocok,
            kurang, atau lebih tampil setelah shift ditutup.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_370px] lg:items-start">
          <div className="space-y-4">
            <section className="relative overflow-hidden rounded-[26px] bg-espresso p-5 text-white sm:p-6">
              <div className="pointer-events-none absolute -top-16 -right-10 size-56 rounded-full bg-brand/25 blur-3xl" />
              <div className="dotted-light pointer-events-none absolute inset-0 opacity-20" />
              <div className="relative">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold tracking-[0.08em] uppercase">
                    <span className="size-1.5 rounded-full bg-sun" />
                    Shift berjalan
                  </span>
                  <span className="flex items-center gap-1 text-xs text-white/60">
                    <Clock3 className="size-3" />
                    {formatTime(shift.openedAt)} · {shiftDuration(shift.openedAt)}
                  </span>
                </div>

                <div className="mt-4 flex items-center gap-2">
                  <Store className="size-4 text-sun" />
                  <p className="font-display text-base font-bold">
                    {shift.branch.name}
                  </p>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2.5">
                    <p className="text-xs text-white/55">Transaksi</p>
                    <p className="mt-0.5 text-sm font-bold">
                      {shift.totals.totalTransactions}×
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2.5">
                    <p className="text-xs text-white/55">Item terjual</p>
                    <p className="mt-0.5 text-sm font-bold">
                      {shift.totals.totalItemsSold}
                    </p>
                  </div>
                </div>
              </div>
            </section>

            <ShiftExpenses
              expenses={shift.expenses}
              shiftId={shift.id}
              showCreator={shift.members.length > 1}
            />

            <section className="card overflow-hidden">
              <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Barang terjual hari ini
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {shift.stock.length} produk di shift ini
                  </p>
                </div>
                <Badge tone="neutral">
                  <Cookie className="size-3" />
                  {shift.stock.reduce(
                    (sum, item) => sum + item.soldQty,
                    0,
                  )}{" "}
                  terjual
                </Badge>
              </div>
              <div className="max-h-[300px] divide-y divide-line/70 overflow-y-auto">
                {shift.stock.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-3 px-4 py-2.5 sm:px-5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {item.productName}
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-bold text-ink">
                      {item.soldQty} pcs
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <div className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <CalendarDays className="size-4 shrink-0" />
              Dibuka {formatTime(shift.openedAt)} · {" "}
              {shift.members.map((member) => member.name).join(" & ")} ·{" "}
              {shift.branch.name}
            </div>
          </div>

          <aside className="order-first lg:order-none">
            <div className="lg:sticky lg:top-24">
              <CloseShiftForm
                shiftId={shift.id}
                askAttendance={askAttendance}
                outletRequest={
                  alreadySent
                    ? null
                    : {
                        products: filterProductsForBusinessUnit(
                          products,
                          unitId,
                        ).map(({ id, name }) => ({ id, name })),
                        materials: filterProductsForBusinessUnit(
                          materials,
                          unitId,
                        ),
                      }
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
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
