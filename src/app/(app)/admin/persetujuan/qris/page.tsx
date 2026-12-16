import type { Metadata } from "next";
import Link from "next/link";
import { QrCode, TriangleAlert } from "lucide-react";
import {
  BulkSelectAllCheckbox,
  BulkSelectionProvider,
  BulkSelectRowCheckbox,
} from "@/components/bulk-selection";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { BusinessUnitBadge } from "@/components/business-unit-badge";
import { BusinessUnitFilter } from "@/components/business-unit-filter";
import { PaymentMethodChangeBadge } from "@/components/payment-method-change-badge";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isUuid } from "@/lib/validation";
import { listActiveBusinessUnits } from "@/queries/business-units";
import {
  listQrisApprovals,
  QRIS_APPROVAL_SORT_KEYS,
} from "@/queries/sales";
import { QrisBulkActions } from "./bulk-actions";
import { ReopenQrisReviewActions } from "./reopen-actions";
import { QrisReviewActions } from "./review-actions";

export const metadata: Metadata = {
  title: "Rekonsiliasi QRIS",
};

const PATHNAME = "/admin/persetujuan/qris";

const STATUS_TABS = [
  { label: "Menunggu", value: "PENDING", param: null },
  { label: "Terverifikasi", value: "VERIFIED", param: "terverifikasi" },
  { label: "Bermasalah", value: "DISPUTED", param: "bermasalah" },
] as const;

type Row = Awaited<ReturnType<typeof listQrisApprovals>>["rows"][number];

function baseColumns(): DataTableColumn<Row>[] {
  return [
    {
      id: "invoiceNumber",
      header: "Transaksi QRIS",
      cell: (row) => (
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold">
            <Link
              href={`/admin/laporan/transaksi/${row.id}`}
              className="hover:text-brand hover:underline"
            >
              {row.invoiceNumber}
            </Link>
            {row.paymentMethodName && row.paymentMethodName !== "QRIS" ? (
              <Badge tone="brand" className="px-1.5 py-0.5 text-xs">
                {row.paymentMethodName}
              </Badge>
            ) : null}
            {row.qrisReference ? (
              <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
                Ref {row.qrisReference}
              </Badge>
            ) : (
              <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                <TriangleAlert className="size-2.5" />
                Tanpa referensi
              </Badge>
            )}
            {row.qrisReopenCount > 0 ? (
              <ReversalBadge
                kind={row.qrisStatus === "PENDING" ? "awaiting-review" : "reopened"}
                count={row.qrisReopenCount}
                className="px-1.5 py-0.5 text-xs"
              />
            ) : null}
            <PaymentMethodChangeBadge
              originalPaymentMethod={row.originalPaymentMethod}
              paymentMethod="QRIS"
              splitCashAmount={row.splitCashAmount}
              changedFrom={row.paymentMethodChangedFrom}
              changedAt={row.paymentMethodChangedAt}
              reason={row.paymentMethodChangeReason}
              changeCount={row.paymentMethodChangeCount}
            />
          </p>
          {row.qrisPhotoKey ? (
            <ProofThumbnail
              photoKey={row.qrisPhotoKey}
              label="Foto bukti QRIS"
              showLabel
              className="mt-1.5"
            />
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              Tanpa foto bukti (transaksi lama)
            </p>
          )}
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>
              {row.staffName} · {row.branchName}
              {row.shiftStatus === "CLOSED" ? " · shift ditutup" : " · shift berjalan"}
            </span>
            <BusinessUnitBadge name={row.businessUnitName} />
          </p>
          {row.qrisReviewNote ? (
            <p className="mt-0.5 text-xs text-muted-foreground italic">
              “{row.qrisReviewNote}”
            </p>
          ) : null}
          {row.qrisReopenReason ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              Dibuka kembali: {row.qrisReopenReason}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "createdAt",
      header: "Waktu",
      sortKey: "createdAt",
      hideBelow: "md",
      cell: (row) => (
        <>
          {formatDateTime(row.createdAt)}
          {row.qrisReviewedAt ? (
            <span className="block text-xs text-muted-foreground">
              diproses {formatDateTime(row.qrisReviewedAt)}
              {row.reviewerName ? ` · ${row.reviewerName}` : ""}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: "total",
      header: "Nominal",
      sortKey: "total",
      sortFirst: "desc",
      align: "right",
      cell: (row) => (
        <span
          className={cn(
            "font-bold",
            row.qrisStatus === "DISPUTED" ? "text-berry" : "text-ink",
          )}
        >
          {formatRupiah(row.nonCashAmount)}
          {row.splitCashAmount > 0 ? (
            <span className="block text-xs font-normal text-muted-foreground">
              campur, total {formatRupiah(row.total)}
            </span>
          ) : null}
          {row.paymentFeeAmount > 0 ? (
            <span className="block text-xs font-normal text-muted-foreground">
              MDR {formatRupiah(row.paymentFeeAmount)}
            </span>
          ) : null}
        </span>
      ),
    },
  ];
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function QrisApprovalPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("approvals:manage");
  const canManageReversal = hasPermission(
    user.role,
    "reversal:manage",
    user.permissions,
  );
  const params = await searchParams;
  const rawStatus = firstValue(params.status);
  const missingRefOnly = firstValue(params.tanpaRef) === "1";
  const rawBusinessUnitId = firstValue(params.businessUnitId);
  const businessUnitId = isUuid(rawBusinessUnitId)
    ? rawBusinessUnitId
    : undefined;
  const tab =
    STATUS_TABS.find((t) => t.param === (rawStatus ?? null)) ?? STATUS_TABS[0];
  const state = parseTableParams(params, {
    sortKeys: QRIS_APPROVAL_SORT_KEYS,
    defaultSort: {
      key: "createdAt",
      dir: tab.value === "PENDING" ? "asc" : "desc",
    },
  });
  const [{ rows, total, totalAmount, missingRefCount }, businessUnits] =
    await Promise.all([
      listQrisApprovals(
        tab.value,
        { missingRefOnly, businessUnitId },
        state,
      ),
      listActiveBusinessUnits(),
    ]);

  const columns = baseColumns();
  if (tab.value === "PENDING") {
    columns.unshift({
      id: "select",
      header: <BulkSelectAllCheckbox />,
      className: "w-10 pr-0",
      headerClassName: "w-10 pr-0",
      cell: (row) => (
        <BulkSelectRowCheckbox
          id={row.id}
          label={`Pilih transaksi ${row.invoiceNumber}`}
        />
      ),
    });
    columns.push({
      id: "actions",
      header: "Rekonsiliasi",
      align: "right",
      cell: (row) => (
        <QrisReviewActions
          transactionId={row.id}
          invoiceNumber={row.invoiceNumber}
          total={row.nonCashAmount}
          initialReference={row.qrisReference}
          qrisPhotoKey={row.qrisPhotoKey}
        />
      ),
    });
  } else if (canManageReversal) {
    columns.push({
      id: "actions",
      header: "Koreksi",
      align: "right",
      cell: (row) =>
        row.settlementStatus === "VERIFIED" ? (
          <Link
            href="/admin/persetujuan/setoran?status=terverifikasi"
            className="text-sm font-semibold text-muted-foreground underline hover:text-ink"
            title="Buka kembali setoran terlebih dahulu sebelum mengoreksi rekonsiliasi"
          >
            Setoran terverifikasi
          </Link>
        ) : (
          <ReopenQrisReviewActions
            transactionId={row.id}
            invoiceNumber={row.invoiceNumber}
            total={row.nonCashAmount}
          />
        ),
    });
  }

  const table = (
    <DataTable
      title={
        tab.value === "PENDING"
          ? "Menunggu rekonsiliasi"
          : `QRIS ${tab.label.toLowerCase()}`
      }
      description={`${total} transaksi · ${formatRupiah(totalAmount)}${missingRefCount > 0 ? ` · ${missingRefCount} tanpa referensi` : ""}`}
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex rounded-full border border-line bg-white p-0.5">
            {STATUS_TABS.map((t) => {
              const active = t.value === tab.value;
              return (
                <Link
                  key={t.value}
                  href={tableHref(PATHNAME, params, {
                    status: t.param,
                    [state.keys.page]: null,
                    [state.keys.sort]: null,
                    [state.keys.dir]: null,
                  })}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "inline-flex min-h-10 items-center justify-center rounded-full px-3 text-xs font-semibold transition",
                    active
                      ? "bg-espresso text-white"
                      : "text-muted-foreground hover:text-ink",
                  )}
                >
                  {t.label}
                </Link>
              );
            })}
          </div>
          <Link
            href={tableHref(PATHNAME, params, {
              tanpaRef: missingRefOnly ? null : "1",
              [state.keys.page]: null,
            })}
            scroll={false}
            aria-current={missingRefOnly ? "true" : undefined}
            className={cn(
              "inline-flex min-h-10 items-center justify-center rounded-full border px-3 text-xs font-semibold transition",
              missingRefOnly
                ? "border-espresso bg-espresso text-white"
                : "border-line bg-white text-muted-foreground hover:text-ink",
            )}
          >
            Tanpa referensi
          </Link>
          <BusinessUnitFilter options={businessUnits} value={businessUnitId} />
        </div>
      }
      columns={columns}
      rows={rows}
      total={total}
      state={state}
      pathname={PATHNAME}
      searchParams={params}
      getRowKey={(row) => row.id}
      search={{ placeholder: "Cari invoice, referensi RRN, staff, atau cabang" }}
      showPageSize
      empty={{
        icon: <QrCode className="size-5" />,
        title:
          tab.value === "PENDING"
            ? "Semua QRIS sudah direkonsiliasi"
            : "Belum ada data",
        description:
          tab.value === "PENDING"
            ? "Tidak ada transaksi QRIS yang menunggu pencocokan mutasi."
            : "Belum ada transaksi QRIS dengan filter ini.",
      }}
    />
  );

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Persetujuan"
        title="Rekonsiliasi QRIS"
        description="Cocokkan transaksi QRIS dari kasir dengan mutasi rekening merchant. Transaksi yang ditandai bermasalah (dana tidak masuk) menambah kewajiban setor final staff."
      />
      {tab.value === "PENDING" ? (
        <BulkSelectionProvider selectableIds={rows.map((row) => row.id)}>
          <QrisBulkActions
            items={rows.map((row) => ({
              id: row.id,
              total: row.nonCashAmount,
              businessUnitName: row.businessUnitName,
            }))}
          />
          {table}
        </BulkSelectionProvider>
      ) : (
        table
      )}
    </div>
  );
}
