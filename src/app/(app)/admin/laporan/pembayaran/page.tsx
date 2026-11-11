import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, QrCode, Scale, Wallet } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { StatCard } from "@/components/ui/stat-card";
import { requireAdmin } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatRupiah } from "@/lib/format";
import { reportQuery } from "@/lib/report-filters";
import { getDailyReport, getReportContext } from "@/services/reports";

export const metadata: Metadata = {
  title: "Pembayaran · Laporan",
};

const PATHNAME = "/admin/laporan/pembayaran";
const SORT_KEYS = ["date", "cash", "qris", "total"] as const;

type DayRow = Awaited<ReturnType<typeof getDailyReport>>[number];

function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

const columns: DataTableColumn<DayRow>[] = [
  {
    id: "date",
    header: "Tanggal",
    sortKey: "date",
    sortFirst: "desc",
    cell: (day) => (
      <span className="font-semibold">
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
    id: "cash",
    header: "Tunai",
    sortKey: "cash",
    sortFirst: "desc",
    align: "right",
    cell: (day) => formatRupiah(day.cash),
  },
  {
    id: "qris",
    header: "QRIS",
    sortKey: "qris",
    sortFirst: "desc",
    align: "right",
    cell: (day) => formatRupiah(day.qris),
  },
  {
    id: "split",
    header: "Porsi QRIS",
    align: "right",
    hideBelow: "md",
    cell: (day) =>
      day.total > 0 ? (
        <span className="inline-flex items-center gap-2">
          <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-[#f4e9dd]">
            <span
              className="h-full bg-[#9dc9b7]"
              style={{ width: `${percent(day.qris, day.total)}%` }}
            />
          </span>
          {percent(day.qris, day.total)}%
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "total",
    header: "Total",
    sortKey: "total",
    sortFirst: "desc",
    align: "right",
    cell: (day) => (
      <>
        <span className="font-bold">{formatRupiah(day.total)}</span>
        <span className="block text-[9px] text-muted-foreground">{day.count} trx</span>
      </>
    ),
  },
];

export default async function ReportPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: SORT_KEYS,
    defaultSort: { key: "date", dir: "desc" },
    pageSizes: [31, 62, 92],
  });
  const days = await getDailyReport(context.filters);
  const { rows, total } = paginateInMemory(days, state, {
    sortValues: {
      date: (d) => d.date,
      cash: (d) => d.cash,
      qris: (d) => d.qris,
      total: (d) => d.total,
    },
  });

  const cash = days.reduce((sum, d) => sum + d.cash, 0);
  const qris = days.reduce((sum, d) => sum + d.qris, 0);
  const all = cash + qris;
  const qrisPercent = percent(qris, all);
  const cashPercent = all > 0 ? 100 - qrisPercent : 0;
  const transactionsHref = (method: "CASH" | "QRIS") =>
    `/admin/laporan/transaksi?${reportQuery(context.filters)}&method=${method}`;

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Pembayaran"
      description="Perbandingan penerimaan tunai dan QRIS, total dan per hari."
      context={context}
      exportType="pembayaran"
    >
      <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-4">
        <Link href={transactionsHref("CASH")} className="group block">
          <StatCard
            label="Tunai"
            value={formatRupiah(cash)}
            icon={<Wallet className="size-4" />}
            hint={
              <span className="flex items-center gap-1">
                {cashPercent}% dari omzet · lihat transaksi
                <ChevronRight className="size-3 transition group-hover:translate-x-0.5" />
              </span>
            }
            className="h-full transition group-hover:border-brand/40"
          />
        </Link>
        <Link href={transactionsHref("QRIS")} className="group block">
          <StatCard
            label="QRIS"
            value={formatRupiah(qris)}
            icon={<QrCode className="size-4" />}
            accent="leaf"
            hint={
              <span className="flex items-center gap-1">
                {qrisPercent}% dari omzet · lihat transaksi
                <ChevronRight className="size-3 transition group-hover:translate-x-0.5" />
              </span>
            }
            className="h-full transition group-hover:border-brand/40"
          />
        </Link>
        <StatCard
          label="Total diterima"
          value={formatRupiah(all)}
          icon={<Scale className="size-4" />}
          accent="sun"
          hint={`${days.reduce((sum, d) => sum + d.count, 0)} transaksi`}
        />
      </div>

      <section className="card p-4 sm:p-5">
        <div className="flex h-3 overflow-hidden rounded-full bg-[#f4e9dd]">
          <div
            className="h-full bg-gradient-to-r from-brand to-[#ff9d6d]"
            style={{ width: `${cashPercent}%` }}
          />
          <div className="h-full bg-[#9dc9b7]" style={{ width: `${qrisPercent}%` }} />
        </div>
        <div className="mt-2.5 flex justify-between text-[10px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-brand" />
            Tunai {cashPercent}%
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#9dc9b7]" />
            QRIS {qrisPercent}%
          </span>
        </div>
      </section>

      <DataTable
        title="Rincian per hari"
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
