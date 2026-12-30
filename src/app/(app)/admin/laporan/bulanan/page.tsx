import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownToLine,
  Banknote,
  CalendarDays,
  ChevronDown,
  Filter,
  ReceiptText,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportEntityFilterFields } from "@/components/report-entity-filter";
import { ReportMobileNav } from "@/components/report-mobile-nav";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { PeriodChange } from "@/components/ui/period-change";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import { parseTableParams, type RawSearchParams } from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import {
  getMonthlyReport,
  getMonthlyYearOptions,
  getReportContext,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Rekap bulanan · Laporan",
};

const PATHNAME = "/admin/laporan/bulanan";

type MonthRow = Awaited<ReturnType<typeof getMonthlyReport>>[number] & {
  share: number;
  isFuture: boolean;
};

const columns: DataTableColumn<MonthRow>[] = [
  {
    id: "label",
    header: "Bulan",
    cell: (row) => (
      <div className="min-w-0">
        <p className={cn("font-semibold", row.isFuture && "text-muted-foreground")}>
          {row.label}
        </p>
        <div className="mt-1.5 h-1.5 w-full max-w-40 overflow-hidden rounded-full bg-[#f4e9dd]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
            style={{ width: `${Math.max(row.share > 0 ? 3 : 0, row.share)}%` }}
          />
        </div>
      </div>
    ),
  },
  {
    id: "totalSales",
    header: "Omzet",
    align: "right",
    cell: (row) => (
      <>
        <span className="font-bold">{formatRupiah(row.totalSales)}</span>
        <span className="block text-xs">
          {row.isFuture ? (
            <span className="text-muted-foreground">belum berjalan</span>
          ) : (
            <YearChange current={row.totalSales} previous={row.previous.totalSales} />
          )}
        </span>
      </>
    ),
  },
  {
    id: "split",
    header: "Tunai / QRIS",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <span className="text-sm text-muted-foreground">
        {formatRupiah(row.cashSales)}
        <br />
        {formatRupiah(row.qrisSales)}
      </span>
    ),
  },
  {
    id: "transactionCount",
    header: "Transaksi",
    align: "right",
    hideBelow: "md",
    cell: (row) => row.transactionCount,
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    align: "right",
    hideBelow: "md",
    cell: (row) => (
      <span className={cn(row.totalExpenses === 0 ? "text-muted-foreground" : "text-berry")}>
        {formatRupiah(row.totalExpenses)}
      </span>
    ),
  },
  {
    id: "netSales",
    header: "Setelah pengeluaran",
    align: "right",
    cell: (row) => <span className="font-semibold">{formatRupiah(row.netSales)}</span>,
  },
  {
    id: "shiftCount",
    header: "Shift",
    align: "right",
    hideBelow: "sm",
    cell: (row) => row.shiftCount,
  },
  {
    id: "previous",
    header: "Omzet tahun lalu",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <span className="text-muted-foreground">{formatRupiah(row.previous.totalSales)}</span>
    ),
  },
];

const percentFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

function YearChange({ current, previous }: { current: number; previous: number }) {
  if (previous === 0) return <span className="text-muted-foreground">— vs tahun lalu</span>;
  const change = ((current - previous) / Math.abs(previous)) * 100;
  return (
    <span className={cn(change >= 0 ? "text-leaf" : "text-berry")}>
      {change >= 0 ? "+" : "−"}
      {percentFormat.format(Math.abs(change))}% vs tahun lalu
    </span>
  );
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportMonthlyPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const { filters, branchOptions, staffOptions, businessUnitOptions, today } =
    context;
  const { year, years } = await getMonthlyYearOptions(firstValue(params.tahun), today);
  const months = await getMonthlyReport(year, {
    branchId: filters.branchId,
    staffId: filters.staffId,
    businessUnitId: filters.businessUnitId,
  });
  const currentMonth = today.slice(0, 7);
  const maxSales = Math.max(...months.map((m) => m.totalSales), 1);
  const rows: MonthRow[] = months.map((m) => ({
    ...m,
    share: (m.totalSales / maxSales) * 100,
    isFuture: m.month > currentMonth,
  }));
  // Satu halaman berisi 12 bulan; tabel tanpa sorting/pagination.
  const state = parseTableParams(
    {},
    { sortKeys: [] as const, pageSizes: [12], defaultPageSize: 12 },
  );

  const sum = (pick: (m: (typeof months)[number]) => number) =>
    months.reduce((total, m) => total + pick(m), 0);
  const elapsed = months.filter((m) => m.month <= currentMonth);
  // Perbandingan tahun berjalan memakai bulan yang sudah lewat saja.
  const sumPrevElapsed = (pick: (m: (typeof months)[number]["previous"]) => number) =>
    elapsed.reduce((total, m) => total + pick(m.previous), 0);
  const totals = {
    totalSales: sum((m) => m.totalSales),
    transactionCount: sum((m) => m.transactionCount),
    totalExpenses: sum((m) => m.totalExpenses),
    netSales: sum((m) => m.netSales),
    shiftCount: sum((m) => m.shiftCount),
  };
  // Tahun lalu sampai bulan yang sama dengan bulan terakhir yang sudah berjalan.
  const lastElapsed = elapsed.length > 0 ? elapsed.length : 12;
  const previousRange = {
    fromKey: `${year - 1}-01-01`,
    toKey: new Date(Date.UTC(year - 1, lastElapsed, 0)).toISOString().slice(0, 10),
  };
  const best = months.reduce((top, m) => (m.totalSales > top.totalSales ? m : top), months[0]);

  const query = reportQuery(filters);
  const exportParams = new URLSearchParams(query);
  exportParams.set("type", "bulanan");
  exportParams.set("tahun", String(year));
  const isFiltered = Boolean(
    filters.branchId || filters.staffId || filters.businessUnitId,
  );
  const activeFilterLabel =
    [
      businessUnitOptions.find((unit) => unit.id === filters.businessUnitId)?.name,
      branchOptions.find((branch) => branch.id === filters.branchId)?.name,
      staffOptions.find((staff) => staff.id === filters.staffId)?.name,
    ]
      .filter(Boolean)
      .join(" · ") || "Semua unit, cabang & staff";

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <ReportMobileNav pathname={PATHNAME} query={query} />
      <PageHeader
        eyebrow="Laporan penjualan"
        title="Rekap bulanan"
        description="Omzet dan pengeluaran shift per bulan, dibandingkan dengan bulan yang sama tahun lalu. Belum dikurangi modal barang, jadi bukan laba."
        actions={
          <Link
            href={`/api/admin/reports/export?${exportParams}`}
            className={buttonClass({ variant: "secondary", size: "sm" })}
            prefetch={false}
          >
            <ArrowDownToLine className="size-3.5" />
            Ekspor CSV
          </Link>
        }
      />

      <section className="card p-4 sm:p-5">
        <details className="group sm:[&::details-content]:[content-visibility:visible]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl sm:hidden [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <SlidersHorizontal className="size-4" />
                Filter tahun & entitas
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {year} · {activeFilterLabel}
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
          </summary>

          <form
            key={`${year}|${filters.businessUnitId ?? ""}|${filters.branchId ?? ""}|${filters.staffId ?? ""}`}
            method="get"
            action={PATHNAME}
            className="mt-3 hidden gap-2.5 group-open:grid sm:mt-0 sm:grid sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]"
          >
            {/* Rentang tanggal laporan lain tetap dibawa saat pindah halaman. */}
            <input type="hidden" name="from" value={filters.fromKey} />
            <input type="hidden" name="to" value={filters.toKey} />
            <div>
              <label htmlFor="tahun" className="mb-1 block text-xs font-semibold text-muted-foreground">
                Tahun
              </label>
              <select
                id="tahun"
                name="tahun"
                defaultValue={String(year)}
                className="input-base rounded-lg pr-8"
              >
                {years.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <ReportEntityFilterFields
              businessUnits={businessUnitOptions}
              branches={branchOptions}
              initialBusinessUnitId={filters.businessUnitId}
              initialBranchId={filters.branchId}
            />
            <div>
              <label htmlFor="staffId" className="mb-1 block text-xs font-semibold text-muted-foreground">
                Staff
              </label>
              <select
                id="staffId"
                name="staffId"
                defaultValue={filters.staffId ?? ""}
                className="input-base rounded-lg pr-8"
              >
                <option value="">Semua staff</option>
                {staffOptions.map((staff) => (
                  <option key={staff.id} value={staff.id}>
                    {staff.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className={buttonClass({ size: "md", className: "flex-1 px-4" })}
              >
                <Filter className="size-4" />
                Terapkan
              </button>
              {isFiltered ? (
                <Link
                  href={`${PATHNAME}?from=${filters.fromKey}&to=${filters.toKey}&tahun=${year}`}
                  className={buttonClass({ variant: "ghost", size: "md", className: "px-3" })}
                >
                  Reset
                </Link>
              ) : null}
            </div>
          </form>
        </details>
      </section>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label={`Omzet ${year}`}
          value={formatRupiah(totals.totalSales)}
          icon={<Banknote className="size-4" />}
          change={
            <PeriodChange
              current={totals.totalSales}
              previous={sumPrevElapsed((p) => p.totalSales)}
              previousRange={previousRange}
            />
          }
          hint={best.totalSales > 0 ? `Bulan terbaik: ${best.label}` : "Belum ada penjualan"}
        />
        <StatCard
          label="Omzet setelah pengeluaran"
          value={formatRupiah(totals.netSales)}
          icon={<Wallet className="size-4" />}
          accent={totals.netSales >= 0 ? "leaf" : "sun"}
          change={
            <PeriodChange
              current={totals.netSales}
              previous={sumPrevElapsed((p) => p.netSales)}
              previousRange={previousRange}
            />
          }
          hint={`Pengeluaran ${formatRupiah(totals.totalExpenses)}. Belum dikurangi modal barang.`}
        />
        <StatCard
          label="Transaksi"
          value={`${totals.transactionCount}`}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          change={
            <PeriodChange
              current={totals.transactionCount}
              previous={sumPrevElapsed((p) => p.transactionCount)}
              previousRange={previousRange}
            />
          }
        />
        <StatCard
          label="Shift"
          value={`${totals.shiftCount}`}
          icon={<CalendarDays className="size-4" />}
          accent="neutral"
          hint="Berdasarkan tanggal buka shift"
        />
      </div>

      <DataTable
        title={`Per bulan · ${year}`}
        description="Omzet dan pengeluaran berdasarkan waktu pencatatan. Persentase membandingkan dengan bulan yang sama tahun lalu."
        columns={columns}
        rows={rows}
        total={rows.length}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(row) => row.month}
      />
    </div>
  );
}
