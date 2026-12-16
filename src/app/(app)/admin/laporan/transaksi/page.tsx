import type { Metadata } from "next";
import Link from "next/link";
import { ReceiptText, TriangleAlert } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import {
  paymentLabel,
  SplitPaymentBreakdown,
} from "@/components/payment-kind-badge";
import { PaymentMethodChangeBadge } from "@/components/payment-method-change-badge";
import { ReportDetailPage } from "@/components/report-page";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDateTime, formatRupiah } from "@/lib/format";
import {
  listReportTransactions,
  PAYMENT_METHODS,
  REPORT_TRANSACTION_SORT_KEYS,
  type PaymentMethod,
} from "@/queries";
import { cn } from "@/lib/utils";
import { getReportContext, QRIS_STATUS_LABELS } from "@/services/reports";

export const metadata: Metadata = {
  title: "Transaksi · Laporan",
};

const PATHNAME = "/admin/laporan/transaksi";

type TransactionRow = Awaited<
  ReturnType<typeof listReportTransactions>
>["rows"][number];

const columns: DataTableColumn<TransactionRow>[] = [
  {
    id: "invoiceNumber",
    header: "Invoice",
    sortKey: "invoiceNumber",
    cell: (trx) => (
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold">
          <span className="truncate">{trx.invoiceNumber}</span>
          {trx.paymentMethod === "QRIS" ? (
            trx.qrisReference ? (
              <span className="text-xs font-normal text-muted-foreground">
                · Ref {trx.qrisReference}
              </span>
            ) : (
              <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                <TriangleAlert className="size-3" />
                Tanpa ref
              </Badge>
            )
          ) : null}
          <PaymentMethodChangeBadge
            originalPaymentMethod={trx.originalPaymentMethod}
            paymentMethod={trx.paymentMethod}
            splitCashAmount={trx.splitCashAmount}
            changedFrom={trx.paymentMethodChangedFrom}
            changedAt={trx.paymentMethodChangedAt}
            reason={trx.paymentMethodChangeReason}
            changeCount={trx.paymentMethodChangeCount}
          />
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          <span className="sm:hidden">{formatDateTime(trx.createdAt)} · </span>
          {trx.itemCount} item
          {trx.note ? ` · ${trx.note}` : ""}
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
    cell: (trx) => formatDateTime(trx.createdAt),
  },
  {
    id: "staffName",
    header: "Staff",
    hideBelow: "md",
    cell: (trx) => trx.staffName,
  },
  {
    id: "branchName",
    header: "Cabang",
    hideBelow: "lg",
    cell: (trx) => trx.branchName,
  },
  {
    id: "paymentMethod",
    header: "Metode",
    align: "center",
    cell: (trx) =>
      trx.paymentMethod === "QRIS" ? (
        <div className="inline-flex flex-col items-center gap-0.5">
          <Badge
            tone={
              trx.qrisStatus === "DISPUTED"
                ? "danger"
                : trx.qrisStatus === "PENDING"
                  ? "warning"
                  : "success"
            }
            className="px-1.5 py-0.5 text-xs"
          >
            {paymentLabel(trx)}
          </Badge>
          <SplitPaymentBreakdown
            payment={trx}
            className="block w-28 text-xs whitespace-normal text-muted-foreground"
          />
          {trx.qrisStatus && trx.qrisStatus !== "VERIFIED" ? (
            <span className="text-xs text-muted-foreground">
              {QRIS_STATUS_LABELS[trx.qrisStatus]}
            </span>
          ) : null}
        </div>
      ) : (
        <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
          Tunai
        </Badge>
      ),
  },
  {
    id: "total",
    header: "Total",
    sortKey: "total",
    sortFirst: "desc",
    align: "right",
    cell: (trx) => (
      <>
        <span className="font-bold">{formatRupiah(trx.amount)}</span>
        {trx.amount !== trx.total ? (
          <span className="block text-xs text-muted-foreground">
            dari {formatRupiah(trx.total)}
          </span>
        ) : null}
      </>
    ),
  },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const rawMethod = firstValue(params.method);
  const method = PAYMENT_METHODS.find((m) => m === rawMethod) as
    | PaymentMethod
    | undefined;
  const state = parseTableParams(params, {
    sortKeys: REPORT_TRANSACTION_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
  });
  const { rows, total, totalAmount } = await listReportTransactions(
    { ...context.filters, paymentMethod: method },
    state,
  );

  const methodTabs: { label: string; value: PaymentMethod | null }[] = [
    { label: "Semua", value: null },
    { label: "Tunai", value: "CASH" },
    { label: "QRIS", value: "QRIS" },
    { label: "Campur", value: "SPLIT" },
  ];
  const totalLabel =
    method === "CASH"
      ? "uang tunai"
      : method === "QRIS"
        ? "uang non-tunai"
        : "total";

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Transaksi"
      description="Semua transaksi penjualan dalam periode terpilih. Klik baris untuk melihat rincian belanjanya."
      context={context}
      exportType="transaksi"
      extraParams={{ method }}
    >
      <DataTable
        title="Daftar transaksi"
        description={`${total} transaksi · ${totalLabel} ${formatRupiah(totalAmount)}`}
        actions={
          <div className="flex rounded-full border border-line bg-white p-0.5">
            {methodTabs.map((tab) => {
              const active = (method ?? null) === tab.value;
              return (
                <Link
                  key={tab.label}
                  href={tableHref(PATHNAME, params, {
                    method: tab.value,
                    [state.keys.page]: null,
                  })}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
                    active
                      ? "bg-espresso text-white"
                      : "text-muted-foreground hover:text-ink",
                  )}
                >
                  {tab.label}
                </Link>
              );
            })}
          </div>
        }
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(trx) => trx.id}
        getRowHref={(trx) => tableHref(`${PATHNAME}/${trx.id}`, params, {})}
        search={{ placeholder: "Cari invoice, staff, atau cabang" }}
        showPageSize
        empty={{
          icon: <ReceiptText className="size-5" />,
          title: "Belum ada transaksi",
          description: "Tidak ada transaksi pada periode dan filter ini.",
        }}
      />
    </ReportDetailPage>
  );
}
