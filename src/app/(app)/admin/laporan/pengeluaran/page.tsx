import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { requireAdmin } from "@/lib/auth";
import { parseTableParams, type RawSearchParams } from "@/lib/data-table";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { listReportExpenses, REPORT_EXPENSE_SORT_KEYS } from "@/queries";
import { getReportContext } from "@/services/reports";

export const metadata: Metadata = {
  title: "Pengeluaran · Laporan",
};

const PATHNAME = "/admin/laporan/pengeluaran";

type ExpenseRow = Awaited<ReturnType<typeof listReportExpenses>>["rows"][number];

const columns: DataTableColumn<ExpenseRow>[] = [
  {
    id: "description",
    header: "Keterangan",
    cell: (expense) => (
      <div className="min-w-0">
        <p className="font-semibold break-words">{expense.description}</p>
        <p className="mt-0.5 text-[9px] text-muted-foreground md:hidden">
          {expense.branchName} · {expense.staffName}
        </p>
      </div>
    ),
  },
  {
    id: "createdAt",
    header: "Waktu",
    sortKey: "createdAt",
    sortFirst: "desc",
    hideBelow: "sm",
    cell: (expense) => formatDateTime(expense.createdAt),
  },
  {
    id: "branchName",
    header: "Cabang",
    hideBelow: "md",
    cell: (expense) => expense.branchName,
  },
  {
    id: "staffName",
    header: "Staff",
    hideBelow: "md",
    cell: (expense) => expense.staffName,
  },
  {
    id: "amount",
    header: "Jumlah",
    sortKey: "amount",
    sortFirst: "desc",
    align: "right",
    cell: (expense) => (
      <span className="font-bold text-berry">{formatRupiah(expense.amount)}</span>
    ),
  },
];

export default async function ReportExpensesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: REPORT_EXPENSE_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
    pageSizes: [25, 50, 100],
  });
  const { rows, total, totalAmount } = await listReportExpenses(
    context.filters,
    state,
  );

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Pengeluaran"
      description="Pengeluaran shift berdasarkan waktu pencatatan. Klik baris untuk membuka shift-nya."
      context={context}
      exportType="pengeluaran"
    >
      <DataTable
        title="Semua pengeluaran"
        description={`${total} pengeluaran · total ${formatRupiah(totalAmount)}${state.q ? " (sesuai pencarian)" : ""}`}
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(expense) => expense.id}
        getRowHref={(expense) => `/shifts/${expense.shiftId}`}
        search={{ placeholder: "Cari keterangan, staff, atau cabang" }}
        showPageSize
        empty={{
          icon: <Wallet className="size-5" />,
          title: "Belum ada pengeluaran",
          description: "Tidak ada pengeluaran pada periode dan filter ini.",
        }}
      />
    </ReportDetailPage>
  );
}
