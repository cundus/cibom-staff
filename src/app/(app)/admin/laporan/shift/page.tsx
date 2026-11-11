import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, CalendarRange, CircleAlert } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requireAdmin } from "@/lib/auth";
import { parseTableParams, type RawSearchParams } from "@/lib/data-table";
import { formatDate, formatRupiah, formatTime } from "@/lib/format";
import {
  getReportFilterOptions,
  listReportShifts,
  REPORT_SHIFT_SORT_KEYS,
} from "@/lib/queries";
import { parseReportFilters, reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Riwayat shift · Laporan",
};

const PATHNAME = "/admin/laporan/shift";

type ShiftRow = Awaited<ReturnType<typeof listReportShifts>>["rows"][number];

const columns: DataTableColumn<ShiftRow>[] = [
  {
    id: "openedAt",
    header: "Waktu",
    sortKey: "openedAt",
    sortFirst: "desc",
    cell: (shift) => (
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-semibold">
          {formatDate(shift.openedAt, { day: "numeric", month: "short", year: "numeric" })}
          <Badge
            tone={shift.status === "OPEN" ? "warning" : "success"}
            className="px-1.5 py-0.5 text-[8px]"
          >
            {shift.status === "OPEN" ? "Aktif" : "Selesai"}
          </Badge>
        </p>
        <p className="mt-0.5 text-[9px] text-muted-foreground">
          {formatTime(shift.openedAt)}
          {shift.closedAt ? `–${formatTime(shift.closedAt)}` : " · berjalan"}
          <span className="sm:hidden"> · {shift.staffName}</span>
        </p>
      </div>
    ),
  },
  {
    id: "staffName",
    header: "Staff",
    sortKey: "staffName",
    hideBelow: "sm",
    cell: (shift) => (
      <span className="flex items-center gap-1.5">
        <Avatar name={shift.staffName} size="sm" />
        <span className="truncate font-medium">{shift.staffName}</span>
      </span>
    ),
  },
  {
    id: "branchName",
    header: "Cabang",
    sortKey: "branchName",
    hideBelow: "md",
    cell: (shift) => shift.branchName,
  },
  {
    id: "totalSales",
    header: "Omzet",
    sortKey: "totalSales",
    sortFirst: "desc",
    align: "right",
    cell: (shift) => (
      <>
        <span className="font-bold">{formatRupiah(shift.totalSales)}</span>
        <span className="block text-[9px] text-muted-foreground">
          {shift.totalTransactions} trx
        </span>
      </>
    ),
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    align: "right",
    hideBelow: "lg",
    cell: (shift) => (
      <span className={cn(shift.totalExpenses === 0 && "text-muted-foreground")}>
        {formatRupiah(shift.totalExpenses)}
      </span>
    ),
  },
  {
    id: "netSales",
    header: "Hasil",
    sortKey: "netSales",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (shift) => <span className="font-semibold">{formatRupiah(shift.netSales)}</span>,
  },
  {
    id: "cashDifference",
    header: "Selisih kas",
    sortKey: "cashDifference",
    align: "right",
    cell: (shift) =>
      shift.status === "OPEN" ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span
          className={cn(
            "font-semibold",
            (shift.cashDifference ?? 0) === 0 ? "text-leaf" : "text-[#a0710a]",
          )}
        >
          {formatRupiah(shift.cashDifference ?? 0)}
        </span>
      ),
  },
];

export default async function ReportShiftsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const { filters, rangeWarning } = parseReportFilters(params);
  const state = parseTableParams(params, {
    sortKeys: REPORT_SHIFT_SORT_KEYS,
    defaultSort: { key: "openedAt", dir: "desc" },
    pageSizes: [25, 50, 100],
  });

  const [{ rows, total }, options] = await Promise.all([
    listReportShifts(filters, state),
    getReportFilterOptions(),
  ]);
  const branchName = options.branchOptions.find((b) => b.id === filters.branchId)?.name;
  const staffName = options.staffOptions.find((s) => s.id === filters.staffId)?.name;
  const period =
    filters.fromKey === filters.toKey
      ? formatDate(`${filters.fromKey}T12:00:00+07:00`, { day: "numeric", month: "long", year: "numeric" })
      : `${formatDate(`${filters.fromKey}T12:00:00+07:00`, { day: "numeric", month: "short" })} – ${formatDate(`${filters.toKey}T12:00:00+07:00`, { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <Link
        href={`/admin/laporan?${reportQuery(filters)}`}
        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
      >
        <ArrowLeft className="size-3.5" />
        Kembali ke laporan
      </Link>

      <PageHeader
        eyebrow="Laporan penjualan"
        title="Riwayat shift"
        description="Total sepanjang shift, berdasarkan tanggal buka shift. Klik baris untuk melihat detail shift."
      />

      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 font-semibold text-ink">
          <CalendarRange className="size-3.5 text-brand" />
          {period}
        </span>
        <span className="rounded-full border border-line bg-white px-3 py-1.5 text-muted-foreground">
          {branchName ?? "Semua cabang"}
        </span>
        <span className="rounded-full border border-line bg-white px-3 py-1.5 text-muted-foreground">
          {staffName ?? "Semua staff"}
        </span>
        <Link
          href={`/admin/laporan?${reportQuery(filters)}`}
          className="px-1 font-semibold text-brand hover:underline"
        >
          Ubah filter
        </Link>
      </div>

      {rangeWarning ? (
        <p className="flex items-center gap-2 rounded-2xl border border-[#f1d8a8] bg-[#fff7e8] px-4 py-3 text-xs text-[#8a5a00]">
          <CircleAlert className="size-4 shrink-0" />
          {rangeWarning}
        </p>
      ) : null}

      <DataTable
        title="Semua shift"
        description={`${total} shift pada periode ini`}
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(shift) => shift.id}
        getRowHref={(shift) => `/shifts/${shift.id}`}
        search={{ placeholder: "Cari nama staff atau cabang" }}
        showPageSize
        empty={{
          icon: <CalendarRange className="size-5" />,
          title: "Tidak ada shift",
          description: "Belum ada shift pada periode dan filter ini.",
        }}
      />
    </div>
  );
}
