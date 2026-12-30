import type { Metadata } from "next";
import { Store } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import { getBranchReport, getReportContext } from "@/services/reports";

export const metadata: Metadata = {
  title: "Performa cabang · Laporan",
};

const PATHNAME = "/admin/laporan/cabang";
const SORT_KEYS = [
  "branchName",
  "transactionCount",
  "totalSales",
  "totalExpenses",
  "netSales",
  "shiftCount",
  "averagePerShift",
  "cashDifference",
] as const;

type BranchRow = Awaited<ReturnType<typeof getBranchReport>>[number] & {
  share: number;
};

const columns: DataTableColumn<BranchRow>[] = [
  {
    id: "branchName",
    header: "Cabang",
    sortKey: "branchName",
    cell: (branch) => (
      <div className="min-w-0">
        <p className="truncate font-semibold">{branch.branchName}</p>
        <div className="mt-1.5 h-1.5 w-full max-w-48 overflow-hidden rounded-full bg-[#f4e9dd]">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#d98a54] to-sun"
            style={{ width: `${Math.max(branch.share > 0 ? 3 : 0, branch.share)}%` }}
          />
        </div>
      </div>
    ),
  },
  {
    id: "transactionCount",
    header: "Transaksi",
    sortKey: "transactionCount",
    sortFirst: "desc",
    align: "right",
    hideBelow: "sm",
    cell: (branch) => branch.transactionCount,
  },
  {
    id: "totalSales",
    header: "Omzet",
    sortKey: "totalSales",
    sortFirst: "desc",
    align: "right",
    cell: (branch) => (
      <>
        <span className="font-bold">{formatRupiah(branch.totalSales)}</span>
        <span className="block text-xs text-muted-foreground">
          {branch.share.toFixed(1)}% dari total
        </span>
      </>
    ),
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    sortKey: "totalExpenses",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (branch) => (
      <>
        <span className={cn(branch.totalExpenses === 0 ? "text-muted-foreground" : "text-berry")}>
          {formatRupiah(branch.totalExpenses)}
        </span>
        <span className="block text-xs text-muted-foreground">
          {branch.expenseCount} catatan
        </span>
      </>
    ),
  },
  {
    id: "netSales",
    header: "Setelah pengeluaran",
    sortKey: "netSales",
    sortFirst: "desc",
    align: "right",
    cell: (branch) => <span className="font-semibold">{formatRupiah(branch.netSales)}</span>,
  },
  {
    id: "shiftCount",
    header: "Shift",
    sortKey: "shiftCount",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (branch) => (
      <>
        <span className={cn(branch.shiftCount === 0 && "text-muted-foreground")}>
          {branch.shiftCount}
        </span>
        <span className="block text-xs text-muted-foreground">
          {branch.shiftCount > 0 ? `rata-rata ${formatRupiah(branch.averagePerShift)}` : "belum ada shift"}
        </span>
      </>
    ),
  },
  {
    id: "cashDifference",
    header: "Selisih kas",
    sortKey: "cashDifference",
    align: "right",
    hideBelow: "lg",
    cell: (branch) =>
      branch.shiftCount === 0 ? (
        <span className="text-muted-foreground">—</span>
      ) : (
        <span
          className={cn(
            "font-semibold",
            branch.cashDifference === 0 ? "text-leaf" : "text-[#a0710a]",
          )}
        >
          {formatRupiah(branch.cashDifference)}
        </span>
      ),
  },
];

export default async function ReportBranchesPage({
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
  const branches = await getBranchReport(context.filters);
  const totalSales = branches.reduce((sum, b) => sum + b.totalSales, 0);
  const withShare: BranchRow[] = branches.map((branch) => ({
    ...branch,
    share: totalSales > 0 ? (branch.totalSales / totalSales) * 100 : 0,
  }));
  const { rows, total } = paginateInMemory(withShare, state, {
    sortValues: {
      branchName: (b) => b.branchName,
      transactionCount: (b) => b.transactionCount,
      totalSales: (b) => b.totalSales,
      totalExpenses: (b) => b.totalExpenses,
      netSales: (b) => b.netSales,
      shiftCount: (b) => b.shiftCount,
      averagePerShift: (b) => b.averagePerShift,
      cashDifference: (b) => b.cashDifference,
    },
    searchText: (b) => b.branchName,
  });

  // Klik cabang → riwayat shift cabang itu dengan periode yang sama.
  const shiftHref = (branchId: string) =>
    `/admin/laporan/shift?${reportQuery({ ...context.filters, branchId })}`;

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Performa cabang"
      description="Omzet dan pengeluaran per gerobak. Jumlah shift, rata-rata per shift, dan selisih kas dihitung dari shift yang dibuka pada periode ini. Klik cabang untuk melihat shift-nya."
      context={context}
      exportType="cabang"
    >
      <DataTable
        title="Semua cabang"
        description={`${total} cabang · total omzet ${formatRupiah(totalSales)}`}
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(branch) => branch.branchId}
        getRowHref={(branch) => shiftHref(branch.branchId)}
        search={{ placeholder: "Cari nama cabang" }}
        showPageSize
        empty={{
          icon: <Store className="size-5" />,
          title: "Belum ada data cabang",
          description: context.filters.staffId
            ? "Staff ini belum punya penjualan, pengeluaran, atau shift pada periode ini."
            : "Belum ada cabang aktif.",
        }}
      />
    </ReportDetailPage>
  );
}
