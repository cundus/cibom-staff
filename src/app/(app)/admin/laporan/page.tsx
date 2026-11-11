import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  CircleAlert,
  Cookie,
  Filter,
  ReceiptText,
  Scale,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { requireAdmin } from "@/lib/auth";
import {
  fillDailySeries,
  getReportData,
  type ReportFilters,
} from "@/lib/queries";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatTime,
  jakartaDateKey,
} from "@/lib/format";
import { cn } from "@/lib/format";
import { isUuid } from "@/lib/validation";

export const metadata: Metadata = {
  title: "Laporan penjualan",
};

function validDateKey(value: string | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00+07:00`);
  return Number.isNaN(date.getTime()) ? null : value;
}

function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return jakartaDateKey(date);
}

function buildQuery(
  from: string,
  to: string,
  branchId?: string,
  staffId?: string,
) {
  const params = new URLSearchParams({ from, to });
  if (branchId) params.set("branchId", branchId);
  if (staffId) params.set("staffId", staffId);
  return params.toString();
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    branchId?: string;
    staffId?: string;
  }>;
}) {
  await requireAdmin();
  const query = await searchParams;
  const today = jakartaDateKey();
  let fromKey = validDateKey(query.from) ?? today;
  let toKey = validDateKey(query.to) ?? today;
  let rangeWarning: string | null = null;

  if (fromKey > toKey) {
    [fromKey, toKey] = [toKey, fromKey];
  }

  const spanDays =
    (new Date(`${toKey}T12:00:00+07:00`).getTime() -
      new Date(`${fromKey}T12:00:00+07:00`).getTime()) /
      86_400_000 +
    1;
  if (spanDays > 92) {
    toKey = addDays(fromKey, 91);
    rangeWarning =
      "Rentang dibatasi maksimal 92 hari agar laporan tetap ringan.";
  }

  const filters: ReportFilters = {
    fromKey,
    toKey,
    branchId: isUuid(query.branchId) ? query.branchId : undefined,
    staffId: isUuid(query.staffId) ? query.staffId : undefined,
  };
  const data = await getReportData(filters);
  const chart = fillDailySeries(fromKey, toKey, data.series);
  const maxChart = Math.max(...chart.map((day) => day.total), 1);
  const maxProduct = Math.max(
    ...data.topProducts.map((product) => product.quantity),
    1,
  );
  const maxBranch = Math.max(
    ...data.branchRows.map((branch) => branch.totalSales),
    1,
  );
  const qrisPercent =
    data.metrics.totalSales > 0
      ? Math.round(
          (data.metrics.totalQrisSales / data.metrics.totalSales) * 100,
        )
      : 0;
  const cashPercent = data.metrics.totalSales > 0 ? 100 - qrisPercent : 0;
  const averagePerTransaction =
    data.metrics.totalTransactions > 0
      ? Math.round(data.metrics.totalSales / data.metrics.totalTransactions)
      : 0;
  const exportParams = new URLSearchParams({ from: fromKey, to: toKey });
  if (filters.branchId) exportParams.set("branchId", filters.branchId);
  if (filters.staffId) exportParams.set("staffId", filters.staffId);
  const selectedBranch = data.branchOptions.find(
    (branch) => branch.id === filters.branchId,
  );
  const selectedStaff = data.staffOptions.find(
    (staff) => staff.id === filters.staffId,
  );
  const isFiltered = Boolean(filters.branchId || filters.staffId);
  const presets = [
    { label: "Hari ini", from: today, to: today },
    { label: "7 hari", from: addDays(today, -6), to: today },
    { label: "30 hari", from: addDays(today, -29), to: today },
  ];
  const chartIsDense = chart.length > 14;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-[11px] font-bold tracking-[0.12em] text-brand uppercase">
            <ChartNoAxesColumnIncreasing className="size-3.5" />
            Panel admin · CIBOM
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Laporan penjualan
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Pantau omzet, transaksi, dan kesehatan kas semua cabang dalam satu
            tempat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/api/admin/reports/export?${exportParams.toString()}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
            prefetch={false}
          >
            <ArrowDownToLine className="size-3.5" />
            Ekspor CSV
          </Link>
          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-2 text-[10px] font-semibold text-muted-foreground sm:flex">
            <span className="size-1.5 rounded-full bg-leaf" />
            Data real-time
          </span>
        </div>
      </div>

      <section className="card p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 flex items-center gap-1.5 text-[10px] font-bold tracking-wide text-muted-foreground uppercase">
              <CalendarRange className="size-3.5" />
              Periode
            </span>
            {presets.map((preset) => {
              const active = fromKey === preset.from && toKey === preset.to;
              return (
                <Link
                  key={preset.label}
                  href={`/admin/laporan?${buildQuery(
                    preset.from,
                    preset.to,
                    filters.branchId,
                    filters.staffId,
                  )}`}
                  className={cn(
                    "rounded-full border px-2.5 py-1.5 text-[10px] font-semibold transition",
                    active
                      ? "border-espresso bg-espresso text-white"
                      : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                  )}
                >
                  {preset.label}
                </Link>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground">
            {formatDate(`${fromKey}T12:00:00+07:00`)} —{" "}
            {formatDate(`${toKey}T12:00:00+07:00`)}
          </p>
        </div>

        <form
          method="get"
          action="/admin/laporan"
          className="mt-3 grid gap-2.5 border-t border-line/70 pt-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_1fr_auto]"
        >
          <div>
            <label
              htmlFor="from"
              className="mb-1 block text-[10px] font-semibold text-muted-foreground"
            >
              Dari tanggal
            </label>
            <input
              id="from"
              name="from"
              type="date"
              defaultValue={fromKey}
              className="input-base h-10 rounded-lg text-[12px]"
            />
          </div>
          <div>
            <label
              htmlFor="to"
              className="mb-1 block text-[10px] font-semibold text-muted-foreground"
            >
              Sampai tanggal
            </label>
            <input
              id="to"
              name="to"
              type="date"
              defaultValue={toKey}
              className="input-base h-10 rounded-lg text-[12px]"
            />
          </div>
          <div>
            <label
              htmlFor="branchId"
              className="mb-1 block text-[10px] font-semibold text-muted-foreground"
            >
              Cabang
            </label>
            <select
              id="branchId"
              name="branchId"
              defaultValue={filters.branchId ?? ""}
              className="input-base h-10 rounded-lg pr-8 text-[12px]"
            >
              <option value="">Semua cabang</option>
              {data.branchOptions.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="staffId"
              className="mb-1 block text-[10px] font-semibold text-muted-foreground"
            >
              Staff
            </label>
            <select
              id="staffId"
              name="staffId"
              defaultValue={filters.staffId ?? ""}
              className="input-base h-10 rounded-lg pr-8 text-[12px]"
            >
              <option value="">Semua staff</option>
              {data.staffOptions.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className={buttonClass({
                size: "md",
                className: "h-10 flex-1 px-4 text-[12px]",
              })}
            >
              <Filter className="size-3.5" />
              Terapkan
            </button>
            {isFiltered ? (
              <Link
                href={`/admin/laporan?from=${fromKey}&to=${toKey}`}
                className={buttonClass({
                  variant: "ghost",
                  size: "md",
                  className: "h-10 px-2 text-[11px]",
                })}
              >
                Reset
              </Link>
            ) : null}
          </div>
        </form>

        {isFiltered ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-muted-foreground">Filter aktif:</span>
            {selectedBranch ? (
              <Badge tone="brand">{selectedBranch.name}</Badge>
            ) : null}
            {selectedStaff ? (
              <Badge tone="neutral">{selectedStaff.name}</Badge>
            ) : null}
          </div>
        ) : null}
        {rangeWarning ? (
          <p className="mt-2 flex items-center gap-1.5 text-[10px] text-[#8a6107]">
            <CircleAlert className="size-3" />
            {rangeWarning}
          </p>
        ) : null}
      </section>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-3">
        <StatCard
          label="Total omzet"
          value={formatRupiah(data.metrics.totalSales)}
          icon={<Banknote className="size-4" />}
          hint={
            selectedBranch || selectedStaff
              ? "Sesuai filter aktif"
              : "Semua cabang"
          }
        />
        <StatCard
          label="Total pengeluaran"
          value={formatRupiah(data.metrics.totalExpenses)}
          icon={<Wallet className="size-4" />}
          accent="sun"
          hint={`${data.expenses.length} pengeluaran dalam periode terpilih`}
        />
        <StatCard
          label="Hasil setelah pengeluaran"
          value={formatRupiah(data.metrics.netSales)}
          icon={<Banknote className="size-4" />}
          accent={data.metrics.netSales >= 0 ? "leaf" : "sun"}
          hint="Omzet tunai + QRIS dikurangi pengeluaran shift"
        />
        <StatCard
          label="Transaksi"
          value={`${data.metrics.totalTransactions}`}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          hint={`${data.metrics.totalItemsSold} item terjual`}
        />
        <StatCard
          label="Rata-rata / trx"
          value={formatRupiah(averagePerTransaction)}
          icon={<TrendingUp className="size-4" />}
          accent="leaf"
          hint="Nilai belanja pelanggan"
        />
        <StatCard
          label="Selisih kas"
          value={formatRupiah(data.cashVariance)}
          icon={<Scale className="size-4" />}
          accent={data.cashVariance === 0 ? "leaf" : "sun"}
          hint={`${data.closedShiftCount} shift ditutup`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-5">
        <div className="min-w-0 space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold tracking-[-0.01em] text-ink">
                  Tren omzet
                </h2>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  {chart.length} hari dalam periode terpilih
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-2xl">
                  {formatRupiah(data.metrics.totalSales)}
                </p>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  {data.metrics.totalTransactions} transaksi
                </p>
              </div>
            </div>

            <div className="mt-5 overflow-x-auto pb-1">
              <div
                className="flex h-[180px] items-end gap-1.5 sm:gap-2"
                style={{ minWidth: `${Math.max(280, chart.length * 34)}px` }}
              >
                {chart.map((day, index) => {
                  const height = Math.max(
                    3,
                    Math.round((day.total / maxChart) * 100),
                  );
                  const isLast = index === chart.length - 1;
                  const dateLabel = new Intl.DateTimeFormat("id-ID", {
                    timeZone: "Asia/Jakarta",
                    day: "numeric",
                    month: "short",
                  }).format(new Date(`${day.date}T12:00:00+07:00`));
                  return (
                    <div
                      key={day.date}
                      className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
                      title={`${dateLabel}: ${formatRupiah(day.total)}`}
                    >
                      {!chartIsDense ? (
                        <span className="block text-[8px] font-semibold text-muted-foreground group-hover:block sm:text-[9px]">
                          {day.total > 0
                            ? `${Math.round(day.total / 1000)}rb`
                            : ""}
                        </span>
                      ) : null}
                      <div className="flex w-full flex-1 items-end">
                        <div
                          className={cn(
                            "w-full rounded-t-[5px] transition-all",
                            isLast
                              ? "bg-gradient-to-t from-brand to-[#ff9864]"
                              : "bg-[#f0d1b6] group-hover:bg-[#e6b68e]",
                          )}
                          style={{ height: `${height}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          "max-w-full truncate text-[8px] font-medium text-muted-foreground sm:text-[9px]",
                          isLast && "font-bold text-brand",
                          chartIsDense && index % 3 !== 0 && "opacity-0",
                        )}
                      >
                        {dateLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Performa cabang
                </h2>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Omzet, pengeluaran, dan hasil per gerobak
                </p>
              </div>
              <Store className="size-4 text-[#b7a18e]" />
            </div>
            {data.branchRows.length > 0 ? (
              <div className="space-y-4 p-4 sm:p-5">
                {data.branchRows.map((branch, index) => (
                  <div key={branch.branchId}>
                    <div className="flex items-center gap-2">
                      <span className="grid size-5 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-[9px] font-bold text-[#846d59]">
                        {index + 1}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-[11px] font-semibold text-ink">
                        {branch.branchName}
                      </p>
                      <span className="text-[9px] text-muted-foreground">
                        {branch.transactionCount} trx
                      </span>
                      <span className="text-[11px] font-bold text-ink">
                        {formatRupiah(branch.totalSales)}
                      </span>
                    </div>
                    <div className="mt-1 ml-7 flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
                      <span>Pengeluaran {formatRupiah(branch.totalExpenses)}</span>
                      <span className="font-semibold text-ink">Hasil {formatRupiah(branch.netSales)}</span>
                    </div>
                    <div className="mt-1.5 ml-7 h-1.5 overflow-hidden rounded-full bg-[#f4e9dd]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#d98a54] to-sun"
                        style={{
                          width: `${Math.max(
                            branch.totalSales > 0 ? 4 : 0,
                            (branch.totalSales / maxBranch) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<Store className="size-5" />}
                  title="Belum ada data cabang"
                  description="Data akan muncul setelah ada penjualan atau pengeluaran pada periode ini."
                  className="py-8"
                />
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">Riwayat shift</h2>
                <p className="mt-0.5 text-[10px] text-muted-foreground">Total sepanjang shift, berdasarkan tanggal buka shift.</p>
              </div>
              <span className="text-[10px] text-muted-foreground">
                {data.shifts.length} shift
              </span>
            </div>
            {data.shifts.length > 0 ? (
              <div>
                <div className="hidden grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_0.7fr] gap-3 border-b border-line/70 bg-[#fffaf3] px-5 py-2 text-[9px] font-bold tracking-wide text-muted-foreground uppercase sm:grid">
                  <span>Waktu</span>
                  <span>Staff</span>
                  <span>Cabang</span>
                  <span className="text-right">Omzet</span>
                  <span className="text-right">Kas</span>
                </div>
                <div className="divide-y divide-line/70">
                  {data.shifts.map((shift) => (
                    <Link
                      key={shift.id}
                      href={`/shifts/${shift.id}`}
                      className="group block px-4 py-3 transition hover:bg-[#fffaf3] sm:grid sm:grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_0.7fr] sm:items-center sm:gap-3 sm:px-5"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-9 shrink-0 flex-col items-center justify-center rounded-lg bg-[#f8f1e8] sm:hidden">
                          <span className="font-display text-sm leading-none font-bold text-ink">
                            {new Date(shift.openedAt).getDate()}
                          </span>
                          <span className="text-[7px] text-muted-foreground uppercase">
                            {new Intl.DateTimeFormat("id-ID", {
                              month: "short",
                              timeZone: "Asia/Jakarta",
                            }).format(new Date(shift.openedAt))}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-ink">
                            {formatDate(shift.openedAt, {
                              day: "numeric",
                              month: "short",
                            })}
                            <Badge
                              tone={
                                shift.status === "OPEN" ? "warning" : "success"
                              }
                              className="px-1.5 py-0.5 text-[8px]"
                            >
                              {shift.status === "OPEN" ? "Aktif" : "Selesai"}
                            </Badge>
                          </p>
                          <p className="mt-0.5 text-[9px] text-muted-foreground">
                            {formatTime(shift.openedAt)}
                            {shift.closedAt
                              ? `–${formatTime(shift.closedAt)}`
                              : " · berjalan"}
                            <span className="sm:hidden">
                              {" "}
                              · {shift.staffName}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="hidden items-center gap-1.5 sm:flex">
                        <Avatar name={shift.staffName} size="sm" />
                        <span className="truncate text-[10px] font-medium text-ink">
                          {shift.staffName}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-[10px] text-muted-foreground sm:mt-0 sm:text-ink">
                        {shift.branchName}
                      </p>
                      <div className="mt-1 flex items-center justify-between sm:mt-0 sm:block sm:text-right">
                        <span className="text-[10px] text-muted-foreground sm:hidden">
                          Omzet
                        </span>
                        <span className="text-[11px] font-bold text-ink">
                          {formatRupiah(shift.totalSales)}
                        </span>
                        <span className="block text-[9px] text-muted-foreground">
                          {shift.totalTransactions} trx
                        </span>
                        <span className="block text-[9px] text-muted-foreground">
                          Pengeluaran {formatRupiah(shift.totalExpenses)}
                        </span>
                        <span className="block text-[9px] font-semibold text-ink">
                          Hasil {formatRupiah(shift.netSales)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between sm:mt-0 sm:block sm:text-right">
                        <span className="text-[10px] text-muted-foreground sm:hidden">
                          Selisih kas
                        </span>
                        <span
                          className={cn(
                            "text-[10px] font-semibold",
                            shift.status === "OPEN"
                              ? "text-muted-foreground"
                              : (shift.cashDifference ?? 0) === 0
                                ? "text-leaf"
                                : "text-[#a0710a]",
                          )}
                        >
                          {shift.status === "OPEN"
                            ? "—"
                            : formatRupiah(shift.cashDifference ?? 0)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<CalendarRange className="size-5" />}
                  title="Tidak ada shift"
                  description="Belum ada shift pada periode dan filter ini."
                  className="py-8"
                />
              </div>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-ink">
                Ringkasan pembayaran
              </h2>
              <Wallet className="size-4 text-[#b7a18e]" />
            </div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-[#f4e9dd]">
              <div
                className="h-full bg-gradient-to-r from-brand to-[#ff9d6d]"
                style={{ width: `${cashPercent}%` }}
              />
              <div
                className="h-full bg-[#9dc9b7]"
                style={{ width: `${qrisPercent}%` }}
              />
            </div>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="size-2 rounded-full bg-brand" />
                  Tunai
                </span>
                <span className="text-[11px] font-bold text-ink">
                  {formatRupiah(data.metrics.totalCashSales)}{" "}
                  <span className="text-[9px] font-normal text-muted-foreground">
                    ({cashPercent}%)
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
                  <span className="size-2 rounded-full bg-[#9dc9b7]" />
                  QRIS
                </span>
                <span className="text-[11px] font-bold text-ink">
                  {formatRupiah(data.metrics.totalQrisSales)}{" "}
                  <span className="text-[9px] font-normal text-muted-foreground">
                    ({qrisPercent}%)
                  </span>
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-dashed border-line pt-3">
              <div className="rounded-xl bg-[#fffaf3] px-3 py-2.5">
                <p className="text-[9px] text-muted-foreground">Shift aktif</p>
                <p className="mt-0.5 text-[13px] font-bold text-ink">
                  {data.activeShiftCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#fffaf3] px-3 py-2.5">
                <p className="text-[9px] text-muted-foreground">Shift ditutup</p>
                <p className="mt-0.5 text-[13px] font-bold text-ink">
                  {data.closedShiftCount}
                </p>
              </div>
            </div>

            <div
              className={cn(
                "mt-2 flex items-center gap-2 rounded-xl px-3 py-2.5",
                data.cashVariance === 0
                  ? "bg-leaf-soft text-leaf"
                  : "bg-sun-soft text-[#81631b]",
              )}
            >
              {data.cashVariance === 0 ? (
                <Wallet className="size-3.5 shrink-0" />
              ) : (
                <CircleAlert className="size-3.5 shrink-0" />
              )}
              <p className="text-[10px] leading-relaxed">
                {data.cashVariance === 0
                  ? "Kas semua shift yang ditutup sudah sesuai."
                  : `Ada akumulasi selisih kas ${formatRupiah(data.cashVariance)} dari shift yang ditutup.`}
              </p>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
              <h2 className="font-display text-base font-bold text-ink">Rincian pengeluaran</h2>
              <p className="mt-0.5 text-[10px] text-muted-foreground">
                Berdasarkan waktu pencatatan. {data.expenses.length} pengeluaran sesuai filter.
              </p>
            </div>
            {data.expenses.length > 0 ? (
              <>
                <div className="divide-y divide-line/70">
                  {data.expenses.slice(0, 12).map((expense) => (
                    <Link key={expense.id} href={`/shifts/${expense.shiftId}`}
                      className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#fffaf3] sm:px-5">
                      <div className="min-w-0">
                        <p className="break-words text-xs font-semibold text-ink">{expense.description}</p>
                        <p className="mt-1 break-words text-[10px] text-muted-foreground">{expense.branchName} · {expense.staffName}</p>
                        <p className="mt-0.5 text-[10px] text-muted-foreground">{formatDateTime(expense.createdAt)}</p>
                      </div>
                      <span className="shrink-0 text-xs font-bold text-berry">{formatRupiah(expense.amount)}</span>
                    </Link>
                  ))}
                </div>
                {data.expenses.length > 12 ? (
                  <p className="px-4 py-3 text-[10px] text-muted-foreground sm:px-5">Menampilkan 12 terbaru. Unduh CSV untuk seluruh rincian.</p>
                ) : null}
              </>
            ) : <p className="p-4 text-xs text-muted-foreground sm:p-5">Belum ada pengeluaran pada periode dan filter ini.</p>}
          </section>

          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Produk teratas
                </h2>
                <p className="mt-0.5 text-[10px] text-muted-foreground">
                  Berdasarkan jumlah terjual
                </p>
              </div>
              <Cookie className="size-4 text-[#b7a18e]" />
            </div>
            {data.topProducts.length > 0 ? (
              <div className="mt-4 space-y-3">
                {data.topProducts.map((product, index) => (
                  <div key={product.productName} className="flex gap-2">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-[9px] font-bold text-[#846d59]">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-[11px] font-semibold text-ink">
                          {product.productName}
                        </p>
                        <span className="shrink-0 text-[9px] text-muted-foreground">
                          {product.quantity} pcs
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#f4e9dd]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
                            style={{
                              width: `${Math.max(
                                6,
                                (product.quantity / maxProduct) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="w-16 shrink-0 text-right text-[9px] font-semibold text-ink">
                          {formatRupiah(product.revenue)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Cookie className="size-5" />}
                title="Belum ada penjualan"
                description="Data produk akan muncul setelah ada transaksi."
                className="mt-4 py-8"
              />
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5">
              <h2 className="font-display text-base font-bold text-ink">
                Transaksi terbaru
              </h2>
              <ReceiptText className="size-4 text-[#b7a18e]" />
            </div>
            {data.recentTransactions.length > 0 ? (
              <div className="divide-y divide-line/70">
                {data.recentTransactions.slice(0, 6).map((transaction) => (
                  <div
                    key={transaction.id}
                    className="flex items-center gap-2 px-4 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] font-semibold text-ink">
                        {transaction.invoiceNumber}
                      </p>
                      <p className="mt-0.5 truncate text-[9px] text-muted-foreground">
                        {transaction.staffName} · {transaction.branchName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[10px] font-bold text-ink">
                        {formatRupiah(transaction.total)}
                      </p>
                      <p className="mt-0.5 text-[8px] text-muted-foreground">
                        {transaction.paymentMethod}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-4 py-6 text-center text-[10px] text-muted-foreground">
                Belum ada transaksi.
              </div>
            )}
          </section>

          <Link
            href={`/admin/laporan?${buildQuery(
              addDays(today, -6),
              today,
              filters.branchId,
              filters.staffId,
            )}`}
            className="flex items-center justify-between rounded-2xl border border-dashed border-[#d7c2ad] bg-[#fffaf3] px-4 py-3 text-[11px] font-semibold text-[#816a55] transition hover:border-brand hover:text-brand-dark"
          >
            <span className="flex items-center gap-2">
              <Filter className="size-3.5" />
              Lihat performa 7 hari terakhir
            </span>
            <ChevronRight className="size-3.5" />
          </Link>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-line/80 pt-3 text-[10px] text-muted-foreground">
        <span>
          Laporan untuk {selectedBranch?.name ?? "semua cabang"} ·{" "}
          {selectedStaff?.name ?? "semua staff"}
        </span>
        <Link
          href="/admin"
          className="flex items-center gap-1 font-semibold text-brand hover:text-brand-dark"
        >
          Kembali ke ringkasan
          <ArrowUpRight className="size-3" />
        </Link>
      </div>
    </div>
  );
}
