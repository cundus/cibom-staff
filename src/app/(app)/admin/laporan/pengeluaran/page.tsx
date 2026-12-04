import type { Metadata } from "next";
import Link from "next/link";
import { Tags, TriangleAlert, Wallet } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { detectExpenseAnomalies } from "@/lib/expense-rules";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listReportExpenses, REPORT_EXPENSE_SORT_KEYS } from "@/queries";
import {
  EXPENSE_STATUS_LABELS,
  getExpenseCategoryReport,
  getReportContext,
  parseExpenseListFilter,
  type ExpenseStatusParam,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Pengeluaran · Laporan",
};

const PATHNAME = "/admin/laporan/pengeluaran";

type ExpenseRow = Awaited<ReturnType<typeof listReportExpenses>>["rows"][number];

const STATUS_TONE = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  CANCELLED: "danger",
} as const;

const columns: DataTableColumn<ExpenseRow>[] = [
  {
    id: "description",
    header: "Keterangan",
    cell: (expense) => {
      const flags = detectExpenseAnomalies({
        isAboveLimit: expense.isAboveLimit,
        shiftExpenseCount: expense.shiftExpenseCount,
        createdAt: expense.createdAt,
        shiftClosedAt: expense.shiftClosedAt,
      });
      return (
        <div className="min-w-0">
          <p className="font-semibold break-words">{expense.description}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
              {expense.categoryName ?? "Tanpa kategori"}
            </Badge>
            {flags.includes("ABOVE_LIMIT") ? (
              <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                <TriangleAlert className="size-3" />
                Di atas batas
              </Badge>
            ) : null}
            {flags.includes("REPEATED") ? (
              <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                Berulang ({expense.shiftExpenseCount}×)
              </Badge>
            ) : null}
            {flags.includes("NEAR_CLOSE") ? (
              <Badge tone="danger" className="px-1.5 py-0.5 text-xs">
                Jelang tutup
              </Badge>
            ) : null}
            {expense.reviewReopenCount > 0 ? (
              <ReversalBadge
                kind={
                  expense.status === "PENDING"
                    ? "awaiting-review"
                    : "reopened"
                }
                count={expense.reviewReopenCount}
                className="px-1.5 py-0.5 text-xs"
              />
            ) : null}
            <span className="md:hidden">
              {expense.branchName} · {expense.staffName}
            </span>
          </p>
          {expense.limitReason ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              Alasan nominal besar: {expense.limitReason}
            </p>
          ) : null}
          {expense.status === "REJECTED" && expense.reviewNote ? (
            <p className="mt-0.5 text-xs text-berry">Ditolak: {expense.reviewNote}</p>
          ) : null}
          {expense.status === "CANCELLED" && expense.cancelReason ? (
            <p className="mt-0.5 text-xs text-berry">
              Dibatalkan: {expense.cancelReason}
            </p>
          ) : null}
          {expense.reviewReopenReason ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              Dibuka kembali: {expense.reviewReopenReason}
            </p>
          ) : null}
        </div>
      );
    },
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
    hideBelow: "lg",
    cell: (expense) => expense.branchName,
  },
  {
    id: "staffName",
    header: "Staff",
    hideBelow: "md",
    cell: (expense) => expense.staffName,
  },
  {
    id: "status",
    header: "Status",
    align: "center",
    hideBelow: "sm",
    cell: (expense) => (
      <Badge tone={STATUS_TONE[expense.status]} className="px-1.5 py-0.5 text-xs">
        {EXPENSE_STATUS_LABELS[expense.status]}
      </Badge>
    ),
  },
  {
    id: "amount",
    header: "Jumlah",
    sortKey: "amount",
    sortFirst: "desc",
    align: "right",
    cell: (expense) => (
      <span
        className={cn(
          "font-bold",
          expense.status === "REJECTED" || expense.status === "CANCELLED"
            ? "text-muted-foreground line-through"
            : "text-berry",
        )}
      >
        {formatRupiah(expense.amount)}
      </span>
    ),
  },
];

const STATUS_TABS: { label: string; value: ExpenseStatusParam | null }[] = [
  { label: "Semua", value: null },
  { label: "Menunggu", value: "menunggu" },
  { label: "Disetujui", value: "disetujui" },
  { label: "Ditolak", value: "ditolak" },
  { label: "Dibatalkan", value: "dibatalkan" },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportExpensesPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: REPORT_EXPENSE_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
  });
  const expenseFilter = parseExpenseListFilter({
    status: firstValue(params.status),
    kategori: firstValue(params.kategori),
    anomali: firstValue(params.anomali),
  });
  const [{ rows, total, totalAmount }, categories] = await Promise.all([
    listReportExpenses({ ...context.filters, ...expenseFilter }, state),
    getExpenseCategoryReport(context.filters),
  ]);
  const categoryTotal = categories.reduce((sum, c) => sum + c.totalExpenses, 0);
  const maxCategory = Math.max(...categories.map((c) => c.totalExpenses), 1);
  const pendingTotal = categories.reduce((sum, c) => sum + c.pendingExpenses, 0);
  const rejectedTotal = categories.reduce((sum, c) => sum + c.rejectedExpenses, 0);
  const selectedCategory = categories.find((c) => c.key === expenseFilter.categoryParam);

  const filterHref = (patch: Record<string, string | null>) =>
    tableHref(PATHNAME, params, { ...patch, [state.keys.page]: null });

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Pengeluaran"
      description="Pengeluaran shift berdasarkan waktu pencatatan. Total tidak menghitung pengeluaran yang ditolak. Klik baris untuk membuka shift-nya."
      context={context}
      exportType="pengeluaran"
      extraParams={{
        status: expenseFilter.statusParam,
        kategori: expenseFilter.categoryParam,
        anomali: expenseFilter.flaggedParam,
      }}
    >
      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-ink">Per kategori</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Total {formatRupiah(categoryTotal)}
              {pendingTotal > 0 ? ` · ${formatRupiah(pendingTotal)} menunggu persetujuan` : ""}
              {rejectedTotal > 0 ? ` · ${formatRupiah(rejectedTotal)} ditolak` : ""}
            </p>
          </div>
          {pendingTotal > 0 ? (
            <Link
              href="/admin/persetujuan/pengeluaran"
              className="text-xs font-semibold text-brand hover:underline"
            >
              Proses persetujuan
            </Link>
          ) : null}
        </div>
        {categories.length > 0 ? (
          <div className="mt-4 space-y-3">
            {categories.map((category) => {
              const active = category.key === expenseFilter.categoryParam;
              return (
                <Link
                  key={category.key}
                  href={filterHref({ kategori: active ? null : category.key })}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "block rounded-xl px-2 py-1.5 transition hover:bg-[#fbf5ee]",
                    active && "bg-[#f8efe5] ring-1 ring-[#e8d6c4]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                      <Tags className="size-3 shrink-0 text-muted-foreground" />
                      <span className="truncate">{category.categoryName}</span>
                      <span className="shrink-0 font-normal text-muted-foreground">
                        {category.expenseCount}×
                      </span>
                    </span>
                    <span className="shrink-0 font-bold text-berry">
                      {formatRupiah(category.totalExpenses)}
                    </span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#f4e9dd]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#d98a54] to-sun"
                      style={{
                        width: `${Math.max(category.totalExpenses > 0 ? 3 : 0, (category.totalExpenses / maxCategory) * 100)}%`,
                      }}
                    />
                  </div>
                  {category.pendingExpenses > 0 || category.rejectedExpenses > 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {category.pendingExpenses > 0
                        ? `${formatRupiah(category.pendingExpenses)} menunggu`
                        : ""}
                      {category.pendingExpenses > 0 && category.rejectedExpenses > 0 ? " · " : ""}
                      {category.rejectedExpenses > 0
                        ? `${formatRupiah(category.rejectedExpenses)} ditolak`
                        : ""}
                    </p>
                  ) : null}
                </Link>
              );
            })}
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            Belum ada pengeluaran pada periode ini.
          </p>
        )}
      </section>

      <DataTable
        title={selectedCategory ? `Pengeluaran · ${selectedCategory.categoryName}` : "Semua pengeluaran"}
        description={`${total} pengeluaran · total ${formatRupiah(totalAmount)}${state.q ? " (sesuai pencarian)" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-full border border-line bg-white p-0.5">
              {STATUS_TABS.map((tab) => {
                const active = (expenseFilter.statusParam ?? null) === tab.value;
                return (
                  <Link
                    key={tab.label}
                    href={filterHref({ status: tab.value })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      active ? "bg-espresso text-white" : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
            <Link
              href={filterHref({ anomali: expenseFilter.flaggedOnly ? null : "1" })}
              scroll={false}
              aria-current={expenseFilter.flaggedOnly ? "true" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                expenseFilter.flaggedOnly
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:text-ink",
              )}
            >
              Perlu perhatian
            </Link>
            {selectedCategory ? (
              <Link
                href={filterHref({ kategori: null })}
                scroll={false}
                className="inline-flex min-h-9 items-center rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground hover:text-ink"
              >
                Semua kategori ✕
              </Link>
            ) : null}
          </div>
        }
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(expense) => expense.id}
        getRowHref={(expense) => `/shifts/${expense.shiftId}`}
        search={{ placeholder: "Cari keterangan, kategori, staff, atau cabang" }}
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
