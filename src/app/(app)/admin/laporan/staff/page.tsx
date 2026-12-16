import type { Metadata } from "next";
import { UsersRound } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { Avatar } from "@/components/ui/avatar";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import { getReportShiftStats } from "@/queries/reports";
import { getReportContext, getStaffReport } from "@/services/reports";

export const metadata: Metadata = {
  title: "Kinerja staff · Laporan",
};

const PATHNAME = "/admin/laporan/staff";
const SORT_KEYS = [
  "staffName",
  "shiftCount",
  "totalSales",
  "averagePerShift",
  "transactionCount",
  "totalExpenses",
  "cashDifference",
  "varianceShifts",
] as const;

type StaffRow = Awaited<ReturnType<typeof getStaffReport>>[number] & {
  share: number;
};

const columns: DataTableColumn<StaffRow>[] = [
  {
    id: "staffName",
    header: "Staff",
    sortKey: "staffName",
    cell: (row) => (
      <div className="flex min-w-0 items-center gap-2">
        <Avatar name={row.staffName} size="sm" />
        <div className="min-w-0">
          <p className="truncate font-semibold">{row.staffName}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {row.shiftCount} shift · {row.transactionCount} trx
          </p>
          {row.sharedVarianceShifts > 0 ? (
            <p className="mt-0.5 text-xs text-muted-foreground sm:hidden">
              Selisih bersama {formatRupiah(row.sharedCashDifference)}
            </p>
          ) : null}
        </div>
      </div>
    ),
  },
  {
    id: "shiftCount",
    header: "Shift",
    sortKey: "shiftCount",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <span className={cn(row.shiftCount === 0 && "text-muted-foreground")}>
        {row.shiftCount}
      </span>
    ),
  },
  {
    id: "totalSales",
    header: "Omzet",
    sortKey: "totalSales",
    sortFirst: "desc",
    align: "right",
    cell: (row) => (
      <>
        <span className="font-bold">{formatRupiah(row.totalSales)}</span>
        <span className="block text-xs text-muted-foreground">
          {row.share.toFixed(1)}% dari total
        </span>
      </>
    ),
  },
  {
    id: "averagePerShift",
    header: "Rata-rata / shift",
    sortKey: "averagePerShift",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (row) =>
      row.shiftCount > 0 ? (
        formatRupiah(row.averagePerShift)
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "transactionCount",
    header: "Transaksi",
    sortKey: "transactionCount",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (row) => row.transactionCount,
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    sortKey: "totalExpenses",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <>
        <span className={cn(row.totalExpenses === 0 ? "text-muted-foreground" : "text-berry")}>
          {formatRupiah(row.totalExpenses)}
        </span>
        <span className="block text-xs text-muted-foreground">
          {row.expenseCount} catatan
        </span>
      </>
    ),
  },
  {
    id: "cashDifference",
    header: "Selisih kas",
    sortKey: "cashDifference",
    align: "right",
    hideBelow: "sm",
    cell: (row) =>
      row.shiftCount === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <>
          <span
            className={cn(
              "font-semibold",
              row.cashDifference === 0 ? "text-leaf" : "text-[#a0710a]",
            )}
          >
            {formatRupiah(row.cashDifference)}
          </span>
          {row.cashShortage !== 0 || row.cashOverage !== 0 ? (
            <span className="block text-xs text-muted-foreground">
              kurang {formatRupiah(Math.abs(row.cashShortage))} · lebih{" "}
              {formatRupiah(row.cashOverage)}
            </span>
          ) : null}
          {row.sharedVarianceShifts > 0 ? (
            <span className="block text-xs text-muted-foreground">
              bersama {formatRupiah(row.sharedCashDifference)}
            </span>
          ) : null}
        </>
      ),
  },
  {
    id: "varianceShifts",
    header: "Shift selisih",
    sortKey: "varianceShifts",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (row) => (
      <span
        className={cn(
          row.varianceShifts === 0 ? "text-muted-foreground" : "font-semibold text-[#a0710a]",
        )}
      >
        {row.varianceShifts}
      </span>
    ),
  },
];

export default async function ReportStaffPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: SORT_KEYS,
    defaultSort: { key: "totalSales", dir: "desc" },
  });
  const [staff, shiftStats] = await Promise.all([
    getStaffReport(context.filters),
    getReportShiftStats(context.filters),
  ]);
  const totalSales = staff.reduce((sum, s) => sum + s.totalSales, 0);
  const withShare: StaffRow[] = staff.map((row) => ({
    ...row,
    share: totalSales > 0 ? (row.totalSales / totalSales) * 100 : 0,
  }));
  const { rows, total } = paginateInMemory(withShare, state, {
    sortValues: {
      staffName: (s) => s.staffName,
      shiftCount: (s) => s.shiftCount,
      totalSales: (s) => s.totalSales,
      averagePerShift: (s) => s.averagePerShift,
      transactionCount: (s) => s.transactionCount,
      totalExpenses: (s) => s.totalExpenses,
      cashDifference: (s) => s.cashDifference,
      varianceShifts: (s) => s.varianceShifts,
    },
    searchText: (s) => s.staffName,
  });

  // Klik staff → riwayat shift staff itu dengan periode yang sama.
  const shiftHref = (staffId: string) =>
    `/admin/laporan/shift?${reportQuery({ ...context.filters, staffId })}`;

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Kinerja staff"
      description="Omzet, transaksi, dan pengeluaran dihitung untuk orang yang mencatatnya. Jumlah shift, rata-rata per shift, dan selisih kas dari shift yang dibuka pada periode ini. Klik staff untuk melihat shift-nya."
      context={context}
      exportType="staff"
    >
      <DataTable
        title="Semua staff"
        description={`${total} staff · total omzet ${formatRupiah(totalSales)} · total selisih kas ${formatRupiah(shiftStats.cashVariance)} (selisih shift bersama tampil di setiap orangnya, di total dihitung sekali)`}
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(row) => row.staffId}
        getRowHref={(row) => shiftHref(row.staffId)}
        search={{ placeholder: "Cari nama staff" }}
        showPageSize
        empty={{
          icon: <UsersRound className="size-5" />,
          title: "Belum ada data staff",
          description: context.filters.branchId
            ? "Belum ada penjualan, pengeluaran, atau shift di cabang ini pada periode ini."
            : "Belum ada staff aktif.",
        }}
      />
    </ReportDetailPage>
  );
}
