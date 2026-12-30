import type { Metadata } from "next";
import { Banknote, ReceiptText, TrendingUp, Wallet } from "lucide-react";
import { DailySalesChart } from "@/components/daily-sales-chart";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { PeriodChange } from "@/components/ui/period-change";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { SalesPatterns } from "@/components/sales-patterns";
import {
  getDailyReport,
  getPreviousPeriodTotals,
  getReportContext,
  getSalesPatternReport,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Tren omzet · Laporan",
};

const PATHNAME = "/admin/laporan/omzet";
const SORT_KEYS = ["date", "count", "total", "totalExpenses", "netSales"] as const;

type DayRow = Awaited<ReturnType<typeof getDailyReport>>[number];

const columns: DataTableColumn<DayRow>[] = [
  {
    id: "date",
    header: "Tanggal",
    sortKey: "date",
    sortFirst: "desc",
    cell: (day) => (
      <span className={cn("font-semibold", day.count === 0 && "text-muted-foreground")}>
        {formatDate(`${day.date}T12:00:00+07:00`, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })}
      </span>
    ),
  },
  {
    id: "count",
    header: "Transaksi",
    sortKey: "count",
    sortFirst: "desc",
    align: "right",
    hideBelow: "sm",
    cell: (day) => day.count,
  },
  {
    id: "total",
    header: "Omzet",
    sortKey: "total",
    sortFirst: "desc",
    align: "right",
    cell: (day) => <span className="font-bold">{formatRupiah(day.total)}</span>,
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    sortKey: "totalExpenses",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (day) => (
      <span className={cn(day.totalExpenses === 0 ? "text-muted-foreground" : "text-berry")}>
        {formatRupiah(day.totalExpenses)}
      </span>
    ),
  },
  {
    id: "netSales",
    header: "Setelah pengeluaran",
    sortKey: "netSales",
    sortFirst: "desc",
    align: "right",
    cell: (day) => <span className="font-semibold">{formatRupiah(day.netSales)}</span>,
  },
];

export default async function ReportSalesTrendPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: SORT_KEYS,
    defaultSort: { key: "date", dir: "desc" },
  });
  const [days, previous, patterns] = await Promise.all([
    getDailyReport(context.filters),
    getPreviousPeriodTotals(context.filters),
    getSalesPatternReport(context.filters),
  ]);
  const { rows, total } = paginateInMemory(days, state, {
    sortValues: {
      date: (d) => d.date,
      count: (d) => d.count,
      total: (d) => d.total,
      totalExpenses: (d) => d.totalExpenses,
      netSales: (d) => d.netSales,
    },
  });

  const totalSales = days.reduce((sum, d) => sum + d.total, 0);
  const totalExpenses = days.reduce((sum, d) => sum + d.totalExpenses, 0);
  const totalTransactions = days.reduce((sum, d) => sum + d.count, 0);
  const activeDays = days.filter((d) => d.count > 0).length;
  const best = days.reduce<DayRow | null>(
    (top, d) => (d.total > (top?.total ?? 0) ? d : top),
    null,
  );

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Tren omzet"
      description="Omzet, pengeluaran, dan hasil bersih per hari dalam periode terpilih."
      context={context}
      exportType="omzet"
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Total omzet"
          value={formatRupiah(totalSales)}
          icon={<Banknote className="size-4" />}
          change={
            <PeriodChange
              current={totalSales}
              previous={previous.totalSales}
              previousRange={previous.range}
            />
          }
          hint={`${totalTransactions} transaksi`}
        />
        <StatCard
          label="Rata-rata / hari aktif"
          value={formatRupiah(activeDays > 0 ? Math.round(totalSales / activeDays) : 0)}
          icon={<TrendingUp className="size-4" />}
          accent="leaf"
          hint={`${activeDays} dari ${days.length} hari ada penjualan`}
        />
        <StatCard
          label="Hari terbaik"
          value={best ? formatRupiah(best.total) : "—"}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          hint={
            best
              ? formatDate(`${best.date}T12:00:00+07:00`, {
                  weekday: "long",
                  day: "numeric",
                  month: "short",
                })
              : "Belum ada penjualan"
          }
        />
        <StatCard
          label="Omzet setelah pengeluaran"
          value={formatRupiah(totalSales - totalExpenses)}
          icon={<Wallet className="size-4" />}
          accent={totalSales - totalExpenses >= 0 ? "leaf" : "sun"}
          change={
            <PeriodChange
              current={totalSales - totalExpenses}
              previous={previous.netSales}
              previousRange={previous.range}
            />
          }
          hint={`Pengeluaran ${formatRupiah(totalExpenses)}. Belum dikurangi modal barang.`}
        />
      </div>

      <section className="card p-4 sm:p-5">
        <h2 className="font-display text-base font-bold text-ink">Omzet harian</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {days.length} hari · arahkan kursor ke batang untuk melihat nilainya
        </p>
        <div className="mt-5">
          <DailySalesChart days={days} height={220} />
        </div>
      </section>

      <SalesPatterns patterns={patterns} />

      <DataTable
        title="Rincian per hari"
        description="Hari tanpa transaksi tetap ditampilkan dengan nilai nol."
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(day) => day.date}
        showPageSize
      />
    </ReportDetailPage>
  );
}
