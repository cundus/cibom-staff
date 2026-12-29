import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  CircleCheck,
  CloudSun,
  Cookie,
  ReceiptText,
  Store,
  TrendingUp,
  UsersRound,
  Wallet,
} from "lucide-react";
import { paymentLabel } from "@/components/payment-kind-badge";
import { Avatar } from "@/components/ui/avatar";
import { AllocationAnomalyBadges } from "@/components/allocation-anomaly-badges";
import { BusinessUnitBadge } from "@/components/business-unit-badge";
import { BusinessUnitFilter } from "@/components/business-unit-filter";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import { fillDailySeries } from "@/lib/daily-series";
import { isUuid } from "@/lib/validation";
import { getAdminDashboardData } from "@/queries/dashboard";
import { getCachedBusinessUnits } from "@/queries/master-cache";
import { countPendingExpenses } from "@/queries/expenses";
import { countPendingQris } from "@/queries/sales";
import { countPendingSettlements } from "@/queries/shifts";
import {
  formatDate,
  formatDayLabel,
  formatLongDate,
  formatRupiah,
  formatTime,
  shiftDuration,
} from "@/lib/format";

export const metadata: Metadata = {
  title: "Ringkasan admin",
};

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ businessUnitId?: string }>;
}) {
  const user = await requirePermission("admin:dashboard");
  const params = await searchParams;
  const businessUnitId = isUuid(params.businessUnitId)
    ? params.businessUnitId
    : undefined;
  const [
    data,
    pendingExpenses,
    pendingQris,
    pendingSettlements,
    businessUnits,
  ] = await Promise.all([
    getAdminDashboardData(businessUnitId),
    countPendingExpenses(businessUnitId),
    countPendingQris(businessUnitId),
    countPendingSettlements(businessUnitId),
    getCachedBusinessUnits(),
  ]);
  const firstWord = user.name.split(" ")[0];
  const todayKey = data.todayKey;
  const weekStartKey = data.weekStartKey;
  const chart = fillDailySeries(weekStartKey, todayKey, data.series);
  const maxChart = Math.max(...chart.map((day) => day.total), 1);
  const maxProduct = Math.max(
    ...data.topProducts.map((product) => product.quantity),
    1,
  );
  const unitQuery = businessUnitId ? `?businessUnitId=${businessUnitId}` : "";

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <span className="size-1.5 rounded-full bg-brand" />
            {formatLongDate(new Date())}
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Halo, {firstWord}{" "}
            <span className="inline-block origin-bottom-right -rotate-6">👋</span>
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Ini kondisi bisnis CIBOM hari ini. Semua gerobak terpantau dari sini.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <BusinessUnitFilter
            options={businessUnits}
            value={businessUnitId}
            className="min-h-11 sm:min-h-9"
          />
          <Link
            href="/admin/laporan"
            className={buttonClass({
              size: "sm",
              variant: "secondary",
              className: "min-h-11 text-sm sm:min-h-9",
            })}
          >
            <ChartNoAxesColumnIncreasing className="size-3.5" />
            Laporan lengkap
          </Link>
          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-2 text-xs font-semibold text-muted-foreground sm:flex">
            <CloudSun className="size-3.5 text-sun" />
            {formatTime(new Date())} WIB
          </span>
        </div>
      </div>

      {pendingExpenses.count > 0 ||
      pendingQris.count > 0 ||
      pendingSettlements.count > 0 ? (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {pendingExpenses.count > 0 ? (
            <Link
              href={`/admin/persetujuan/pengeluaran${unitQuery}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-sun/30 bg-sun-soft px-4 py-3 text-sm text-[#8a6107] transition hover:border-sun/60"
            >
              <span>
                <span className="font-bold">{pendingExpenses.count} pengeluaran</span>{" "}
                senilai {formatRupiah(pendingExpenses.amount)} menunggu persetujuan
                {pendingExpenses.aboveLimitCount > 0
                  ? ` (${pendingExpenses.aboveLimitCount} di atas batas)`
                  : ""}
                .
              </span>
              <span className="shrink-0 font-semibold">Proses →</span>
            </Link>
          ) : null}
          {pendingQris.count > 0 ? (
            <Link
              href={`/admin/persetujuan/qris${unitQuery}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-sun/30 bg-sun-soft px-4 py-3 text-sm text-[#8a6107] transition hover:border-sun/60"
            >
              <span>
                <span className="font-bold">{pendingQris.count} QRIS</span> senilai{" "}
                {formatRupiah(pendingQris.amount)} menunggu rekonsiliasi
                {pendingQris.missingRefCount > 0
                  ? ` (${pendingQris.missingRefCount} tanpa ref)`
                  : ""}
                .
              </span>
              <span className="shrink-0 font-semibold">Cocokkan →</span>
            </Link>
          ) : null}
          {pendingSettlements.count > 0 ? (
            <Link
              href={`/admin/persetujuan/setoran${unitQuery}`}
              className="flex items-center justify-between gap-3 rounded-2xl border border-sun/30 bg-sun-soft px-4 py-3 text-sm text-[#8a6107] transition hover:border-sun/60"
            >
              <span>
                <span className="font-bold">{pendingSettlements.count} setoran shift</span>{" "}
                ({formatRupiah(pendingSettlements.closingCash)}) menunggu serah-terima.
              </span>
              <span className="shrink-0 font-semibold">Terima →</span>
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Omzet hari ini"
          value={formatRupiah(data.today.totalSales)}
          icon={<Banknote className="size-4" />}
          hint={
            <span className="flex items-center gap-1 text-leaf">
              <TrendingUp className="size-3" />
              {data.today.totalTransactions} transaksi
            </span>
          }
        />
        <StatCard
          label="Transaksi"
          value={`${data.today.totalTransactions}`}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          hint={`${data.today.totalItemsSold} item terjual`}
        />
        <StatCard
          label="Shift berjalan"
          value={`${data.activeShiftCount}`}
          icon={<Store className="size-4" />}
          accent="leaf"
          hint={`${data.closedToday} shift selesai hari ini`}
        />
        <StatCard
          label="Staff aktif"
          value={`${data.staffCount}`}
          icon={<UsersRound className="size-4" />}
          accent="neutral"
          hint={`${data.branchCount} cabang aktif`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-5">
        <div className="space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold tracking-[-0.01em] text-ink">
                  Omzet 7 hari terakhir
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Akumulasi semua cabang
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-2xl">
                  {formatRupiah(data.week.totalSales)}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {data.week.totalTransactions} transaksi
                </p>
              </div>
            </div>

            <div className="mt-5 flex h-[164px] items-end gap-1.5 sm:gap-2.5">
              {chart.map((day, index) => {
                const height = Math.max(
                  3,
                  Math.round((day.total / maxChart) * 100),
                );
                const isToday = index === chart.length - 1;
                return (
                  <div
                    key={day.date}
                    className="group flex min-w-0 flex-1 flex-col items-center justify-end gap-2"
                    title={`${formatDate(`${day.date}T12:00:00+07:00`)}: ${formatRupiah(day.total)}`}
                  >
                    <span className="block text-xs font-semibold text-muted-foreground group-hover:block">
                      {day.total > 0 ? `${Math.round(day.total / 1000)}rb` : ""}
                    </span>
                    <div className="flex w-full flex-1 items-end">
                      <div
                        className={`w-full rounded-t-[6px] transition-all ${
                          isToday
                            ? "bg-gradient-to-t from-brand to-[#ff9864]"
                            : "bg-[#f2d5bd] group-hover:bg-[#e8b895]"
                        }`}
                        style={{ height: `${height}%` }}
                      />
                    </div>
                    <span
                      className={`text-xs font-semibold ${
                        isToday ? "text-brand" : "text-muted-foreground"
                      }`}
                    >
                      {isToday ? "Hari ini" : formatDayLabel(`${day.date}T12:00:00+07:00`)}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-bold text-ink">
                  Shift berjalan
                </h2>
                <span className="relative flex size-2">
                  <span className="absolute inline-flex size-full animate-ping rounded-full bg-leaf opacity-50" />
                  <span className="relative inline-flex size-2 rounded-full bg-leaf" />
                </span>
                <span className="text-xs text-muted-foreground">
                  {data.activeShiftCount} aktif
                </span>
              </div>
              <Link
                href="/admin/laporan"
                className="flex min-h-9 items-center gap-1 text-sm font-bold text-brand transition hover:text-brand-dark"
              >
                Lihat laporan
                <ChevronRight className="size-3.5" />
              </Link>
            </div>

            {data.activeShifts.length > 0 ? (
              <div className="divide-y divide-line/70">
                {data.activeShifts.map((shift) => (
                  <Link
                    key={shift.id}
                    href={`/shifts/${shift.id}`}
                    className="group flex items-center gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5"
                  >
                    <Avatar name={shift.staffName} size="sm" tone="brand" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">
                        {shift.staffName}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                        <Store className="size-3" />
                        {shift.branchName}
                        <BusinessUnitBadge
                          name={shift.businessUnitName}
                          className="ml-1 shrink-0"
                        />
                        <span className="mx-1 size-0.5 rounded-full bg-[#cdbcaa]" />
                        {formatTime(shift.openedAt)}
                      </p>
                      <AllocationAnomalyBadges
                        isFallbackAllocation={shift.isFallbackAllocation}
                        handoverUnconfirmed={shift.handoverUnconfirmed}
                        allocationStatus={shift.allocationStatus}
                        allocationHasDiscrepancy={shift.allocationHasDiscrepancy}
                        cashToQrisChangeCount={shift.cashToQrisChangeCount}
                        className="mt-1"
                      />
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold text-ink">
                        {formatRupiah(shift.sales)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {shift.transactionCount} trx ·{" "}
                        {shiftDuration(shift.openedAt)}
                      </p>
                    </div>
                    <ChevronRight className="size-3.5 shrink-0 text-[#bfae9e] transition group-hover:translate-x-0.5 group-hover:text-ink" />
                  </Link>
                ))}
              </div>
            ) : (
              <div className="p-4 sm:p-5">
                <EmptyState
                  icon={<Store className="size-5" />}
                  title="Belum ada shift berjalan"
                  description="Saat staff membuka shift, aktivitas jualannya akan muncul di sini."
                  className="py-8"
                />
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <h2 className="font-display text-base font-bold text-ink">
                Transaksi terbaru
              </h2>
              <Link
                href="/admin/laporan"
                className="flex min-h-9 items-center gap-1 text-sm font-bold text-brand hover:text-brand-dark"
              >
                Semua transaksi
                <ArrowUpRight className="size-3" />
              </Link>
            </div>
            {data.recentTransactions.length > 0 ? (
              <div className="divide-y divide-line/70">
                {data.recentTransactions.map((transaction) => (
                  <div
                    key={transaction.id}
                    className="flex items-center gap-3 px-4 py-3 sm:px-5"
                  >
                    <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#f7efe6] text-[#8b725d]">
                      <ReceiptText className="size-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {transaction.invoiceNumber}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {transaction.staffName} · {transaction.branchName} ·{" "}
                        {formatTime(transaction.createdAt)}
                      </p>
                    </div>
                    <span className="hidden rounded-full bg-[#f5ede4] px-2 py-0.5 text-xs font-bold text-[#816b59] min-[390px]:inline">
                      {paymentLabel(transaction)}
                    </span>
                    <p className="shrink-0 text-sm font-bold text-ink">
                      {formatRupiah(transaction.total)}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 sm:p-5">
                <EmptyState
                  icon={<ReceiptText className="size-5" />}
                  title="Belum ada transaksi hari ini"
                  description="Transaksi yang tercatat hari ini akan tampil di sini."
                  className="py-8"
                />
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Produk terlaris
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Hari ini</p>
              </div>
              <span className="grid size-8 place-items-center rounded-lg bg-brand-soft text-brand-dark">
                <Cookie className="size-4" />
              </span>
            </div>

            {data.topProducts.length > 0 ? (
              <div className="mt-4 space-y-3.5">
                {data.topProducts.map((product, index) => (
                  <div key={product.productKey}>
                    <div className="flex items-center gap-2">
                      <span className="grid size-5 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-xs font-bold text-[#846d59]">
                        {index + 1}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                        {product.productName}
                      </p>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {product.quantity} pcs
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-2 pl-7">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#f4e9dd]">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
                          style={{
                            width: `${Math.max(
                              8,
                              (product.quantity / maxProduct) * 100,
                            )}%`,
                          }}
                        />
                      </div>
                      <span className="w-20 shrink-0 text-right text-xs font-semibold text-ink">
                        {formatRupiah(product.revenue)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Cookie className="size-5" />}
                title="Belum ada penjualan"
                description="Produk terlaris muncul setelah ada transaksi hari ini."
                className="mt-4 py-8"
              />
            )}
          </section>

          <section className="relative overflow-hidden rounded-[26px] bg-espresso p-5 text-white">
            <div className="pointer-events-none absolute -top-12 -right-8 size-44 rounded-full bg-brand/25 blur-3xl" />
            <div className="dotted-light pointer-events-none absolute inset-0 opacity-20" />
            <div className="relative">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold tracking-[0.08em] text-white/65 uppercase">
                  <CircleCheck className="size-3 text-[#7ce2b0]" />
                  Operasional
                </span>
                <Wallet className="size-4 text-sun" />
              </div>
              <p className="mt-3 font-display text-lg leading-snug font-bold">
                {data.activeShiftCount > 0
                  ? `${data.activeShiftCount} gerobak sedang jualan`
                  : "Semua gerobak sedang istirahat"}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-white/45">
                {data.closedToday} shift sudah ditutup hari ini. Pantau selisih
                kas di laporan agar setoran tetap rapi.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link
                  href="/admin/staff"
                  className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-sm font-semibold text-white/80 transition hover:bg-white/10"
                >
                  <UsersRound className="size-3.5 text-sun" />
                  Kelola staff
                </Link>
                <Link
                  href="/admin/produk"
                  className="flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5 text-sm font-semibold text-white/80 transition hover:bg-white/10"
                >
                  <Cookie className="size-3.5 text-sun" />
                  Master produk
                </Link>
              </div>
            </div>
          </section>

          <section className="card p-4 sm:p-5">
            <h2 className="font-display text-base font-bold text-ink">
              Akses cepat
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <QuickLink
                href="/admin/laporan"
                icon={<ChartNoAxesColumnIncreasing className="size-4" />}
                label="Laporan"
              />
              <QuickLink
                href="/admin/staff"
                icon={<UsersRound className="size-4" />}
                label="Staff"
              />
              <QuickLink
                href="/admin/cabang"
                icon={<Store className="size-4" />}
                label="Cabang"
              />
              <QuickLink
                href="/admin/produk"
                icon={<Cookie className="size-4" />}
                label="Produk"
              />
            </div>
            <Link
              href="/admin/laporan"
              className="mt-3 flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-brand-soft px-3 py-2.5 text-sm font-bold text-brand-dark transition hover:bg-[#ffe4d5]"
            >
              Unduh rekap penjualan
              <ArrowRight className="size-3.5" />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}

function QuickLink({
  href,
  icon,
  label,
}: {
  href: string;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <Link
      href={href}
      className="flex flex-col items-start gap-2 rounded-xl border border-line bg-[#fffaf3] p-3 transition hover:border-[#d8c5b4] hover:bg-white"
    >
      <span className="grid size-7 place-items-center rounded-lg bg-white text-[#896f59] shadow-sm">
        {icon}
      </span>
      <span className="text-sm font-semibold text-ink">{label}</span>
    </Link>
  );
}
