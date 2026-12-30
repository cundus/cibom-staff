import type { Metadata } from "next";
import Link from "next/link";
import { ClipboardCheck, TriangleAlert } from "lucide-react";
import {
  BulkSelectAllCheckbox,
  BulkSelectionProvider,
  BulkSelectRowCheckbox,
} from "@/components/bulk-selection";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { BusinessUnitBadge } from "@/components/business-unit-badge";
import { BusinessUnitFilter } from "@/components/business-unit-filter";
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
import { detectExpenseAnomalies } from "@/lib/expense-rules";
import { formatDateTime, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isUuid } from "@/lib/validation";
import {
  EXPENSE_APPROVAL_SORT_KEYS,
  listExpenseApprovals,
} from "@/queries/expenses";
import { getCachedBusinessUnits } from "@/queries/master-cache";
import { CancelExpenseActions } from "./cancel-actions";
import { ExpenseBulkActions } from "./bulk-actions";
import { ReopenExpenseReviewActions } from "./reopen-actions";
import { ExpenseReviewActions } from "./review-actions";

export const metadata: Metadata = {
  title: "Persetujuan pengeluaran",
};

const PATHNAME = "/admin/persetujuan/pengeluaran";

const STATUS_TABS = [
  { label: "Menunggu", value: "PENDING", param: null },
  { label: "Disetujui", value: "APPROVED", param: "disetujui" },
  { label: "Ditolak", value: "REJECTED", param: "ditolak" },
] as const;

type Row = Awaited<ReturnType<typeof listExpenseApprovals>>["rows"][number];

function baseColumns(): DataTableColumn<Row>[] {
  return [
    {
      id: "description",
      header: "Pengeluaran",
      cell: (row) => {
        const flags = detectExpenseAnomalies({
          isAboveLimit: row.isAboveLimit,
          shiftExpenseCount: row.shiftExpenseCount,
          createdAt: row.createdAt,
          shiftClosedAt: row.shiftClosedAt,
        });
        return (
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-1.5 font-semibold">
              <span className="break-words">{row.description}</span>
              <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
                {row.categoryName ?? "Tanpa kategori"}
              </Badge>
              {flags.includes("ABOVE_LIMIT") ? (
                <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                  <TriangleAlert className="size-2.5" />
                  Di atas batas
                </Badge>
              ) : null}
              {flags.includes("REPEATED") ? (
                <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                  Berulang ({row.shiftExpenseCount}×)
                </Badge>
              ) : null}
              {flags.includes("NEAR_CLOSE") ? (
                <Badge tone="danger" className="px-1.5 py-0.5 text-xs">
                  Jelang tutup shift
                </Badge>
              ) : null}
              {row.reviewReopenCount > 0 ? (
                <ReversalBadge
                  kind={row.status === "PENDING" ? "awaiting-review" : "reopened"}
                  count={row.reviewReopenCount}
                  className="px-1.5 py-0.5 text-xs"
                />
              ) : null}
            </p>
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>
                {row.staffName} · {row.branchName}
                {row.shiftStatus === "CLOSED" ? " · shift sudah ditutup" : " · shift berjalan"}
              </span>
              <BusinessUnitBadge name={row.businessUnitName} />
            </p>
            {row.receiptPhotoKey ? (
              <ProofThumbnail
                photoKey={row.receiptPhotoKey}
                label="Foto struk pengeluaran"
                className="mt-1.5"
              />
            ) : null}
            {row.overCash && row.status !== "REJECTED" ? (
              <p className="mt-0.5 text-xs font-semibold text-berry">
                Melebihi uang tunai shift. Cek angka nolnya.
              </p>
            ) : null}
            {row.alsoDelivered ? (
              <p className="mt-0.5 text-xs font-semibold text-berry">
                Gudang juga mengirim {row.alsoDelivered} ke cabang ini. Pastikan
                ini dibeli sendiri, bukan kiriman gudang.
              </p>
            ) : null}
            {row.limitReason ? (
              <p className="mt-0.5 text-xs text-[#8a6107]">
                Alasan nominal besar: “{row.limitReason}”
              </p>
            ) : null}
            {row.reviewNote ? (
              <p className="mt-0.5 text-xs text-muted-foreground italic">“{row.reviewNote}”</p>
            ) : null}
            {row.reviewReopenReason ? (
              <p className="mt-0.5 text-xs text-[#8a6107]">
                Dibuka kembali: {row.reviewReopenReason}
              </p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "createdAt",
      header: "Dicatat",
      sortKey: "createdAt",
      hideBelow: "md",
      cell: (row) => (
        <>
          {formatDateTime(row.createdAt)}
          {row.reviewedAt ? (
            <span className="block text-xs text-muted-foreground">
              diproses {formatDateTime(row.reviewedAt)}
              {row.reviewerName ? ` · ${row.reviewerName}` : ""}
            </span>
          ) : null}
        </>
      ),
    },
    {
      id: "amount",
      header: "Nominal",
      sortKey: "amount",
      sortFirst: "desc",
      align: "right",
      cell: (row) => (
        <span
          className={cn(
            "font-bold",
            row.status === "REJECTED" ? "text-muted-foreground line-through" : "text-berry",
          )}
        >
          {formatRupiah(row.amount)}
        </span>
      ),
    },
  ];
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ExpenseApprovalPage({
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
  const rawBusinessUnitId = firstValue(params.businessUnitId);
  const businessUnitId = isUuid(rawBusinessUnitId)
    ? rawBusinessUnitId
    : undefined;
  const tab = STATUS_TABS.find((t) => t.param === (rawStatus ?? null)) ?? STATUS_TABS[0];
  const state = parseTableParams(params, {
    sortKeys: EXPENSE_APPROVAL_SORT_KEYS,
    // Antrian: terlama dulu. Riwayat: terbaru dulu.
    defaultSort: { key: "createdAt", dir: tab.value === "PENDING" ? "asc" : "desc" },
  });
  const [{ rows, total, totalAmount }, businessUnits] = await Promise.all([
    listExpenseApprovals(tab.value, state, { businessUnitId }),
    getCachedBusinessUnits(),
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
          label={`Pilih pengeluaran ${row.description}`}
          disabled={row.overCash}
          disabledTitle="Melebihi uang tunai shift. Cek dan putuskan satu per satu."
        />
      ),
    });
    columns.push({
      id: "actions",
      header: "Keputusan",
      align: "right",
      cell: (row) => (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <CancelExpenseActions
            expenseId={row.id}
            description={row.description}
            amount={row.amount}
          />
          <ExpenseReviewActions
            expenseId={row.id}
            amount={row.amount}
            description={row.description}
          />
        </div>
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
            title="Buka kembali setoran terlebih dahulu sebelum mengoreksi review"
          >
            Setoran terverifikasi
          </Link>
        ) : (
          <ReopenExpenseReviewActions
            expenseId={row.id}
            description={row.description}
            amount={row.amount}
          />
        ),
    });
  }

  const table = (
    <DataTable
      title={tab.value === "PENDING" ? "Menunggu persetujuan" : `Pengeluaran ${tab.label.toLowerCase()}`}
      description={`${total} pengeluaran · ${formatRupiah(totalAmount)}`}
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
                    active ? "bg-espresso text-white" : "text-muted-foreground hover:text-ink",
                  )}
                >
                  {t.label}
                </Link>
              );
            })}
          </div>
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
      search={{ placeholder: "Cari keterangan, kategori, staff, atau cabang" }}
      showPageSize
      empty={{
        icon: <ClipboardCheck className="size-5" />,
        title: tab.value === "PENDING" ? "Tidak ada yang menunggu" : "Belum ada data",
        description:
          tab.value === "PENDING"
            ? "Semua pengeluaran sudah diproses."
            : "Belum ada pengeluaran dengan status ini.",
      }}
    />
  );

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Persetujuan"
        title="Pengeluaran"
        description="Pengeluaran yang dicatat staff menunggu persetujuan. Hanya pengeluaran yang disetujui yang mengurangi kewajiban setor; yang ditolak menjadi kekurangan setor."
      />
      {tab.value === "PENDING" ? (
        <BulkSelectionProvider
          selectableIds={rows.filter((row) => !row.overCash).map((row) => row.id)}
        >
          <ExpenseBulkActions
            items={rows.map((row) => ({
              id: row.id,
              amount: row.amount,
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
