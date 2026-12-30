import type { Metadata } from "next";
import Link from "next/link";
import { Coins, TriangleAlert } from "lucide-react";
import {
  BulkSelectAllCheckbox,
  BulkSelectionProvider,
  BulkSelectRowCheckbox,
} from "@/components/bulk-selection";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { BusinessUnitBadge } from "@/components/business-unit-badge";
import { BusinessUnitFilter } from "@/components/business-unit-filter";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatDateTime, formatRupiah, dayOffsetLabel, jakartaDayDifference } from "@/lib/format";
import { cn } from "@/lib/utils";
import { isUuid } from "@/lib/validation";
import {
  listSettlementApprovals,
  SETTLEMENT_APPROVAL_SORT_KEYS,
} from "@/queries/shifts";
import { getCachedBusinessUnits } from "@/queries/master-cache";
import { SettlementBulkActions } from "./bulk-actions";
import { ReopenSettlementActions } from "./reopen-actions";
import { SettlementReviewActions } from "./review-actions";

export const metadata: Metadata = {
  title: "Persetujuan setoran",
};

const PATHNAME = "/admin/persetujuan/setoran";

const STATUS_TABS = [
  { label: "Belum disetor", value: "PENDING", param: null },
  { label: "Perlu dilengkapi", value: "INCOMPLETE", param: "belum-lengkap" },
  { label: "Sudah diverifikasi", value: "VERIFIED", param: "terverifikasi" },
] as const;

type Row = Awaited<ReturnType<typeof listSettlementApprovals>>["rows"][number];

function baseColumns(
  status: (typeof STATUS_TABS)[number]["value"],
): DataTableColumn<Row>[] {
  return [
    {
      id: "shift",
      header: "Shift & Serah-terima",
      cell: (row) => (
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold">
            <Link
              href={`/shifts/${row.id}`}
              className="hover:text-brand hover:underline"
            >
              {row.staffName} · {row.branchName}
            </Link>
            {row.stockVarianceItems > 0 ? (
              <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                <TriangleAlert className="size-2.5" />
                {row.stockVarianceItems} selisih stok
              </Badge>
            ) : null}
            {row.settlementReopenCount > 0 ? (
              <ReversalBadge
                kind={
                  status === "VERIFIED" ? "reopened" : "awaiting-review"
                }
                count={row.settlementReopenCount}
                className="px-1.5 py-0.5 text-xs"
              />
            ) : null}
          </p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            <span>
              Shift {formatDate(row.openedAt)} · ditutup{" "}
              {formatDateTime(row.closedAt ?? row.openedAt)}
            </span>
            <BusinessUnitBadge name={row.businessUnitName} />
          </p>
          {row.settlementReceivedDate ? (
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Uang diterima</span>
              <span className="font-semibold text-ink">
                {formatDate(row.settlementReceivedDate)}
              </span>
              <Badge
                tone={
                  dayOffsetLabel(row.openedAt, row.settlementReceivedDate) ===
                  "Hari yang sama"
                    ? "neutral"
                    : "warning"
                }
                className="px-1.5 py-0.5 text-xs"
              >
                {dayOffsetLabel(row.openedAt, row.settlementReceivedDate)}
              </Badge>
              {row.settlerName ? (
                <span className="text-muted-foreground">
                  oleh {row.settlerName}
                </span>
              ) : null}
            </p>
          ) : row.settledAt ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              Diverifikasi {formatDateTime(row.settledAt)}
              {row.settlerName ? ` oleh ${row.settlerName}` : ""}
            </p>
          ) : null}
          {status !== "VERIFIED" && row.closedAt ? (
            (() => {
              const waitingDays = jakartaDayDifference(row.closedAt);
              return waitingDays > 0 ? (
                <Badge
                  tone={waitingDays >= 2 ? "danger" : "warning"}
                  className="mt-1 px-1.5 py-0.5 text-xs"
                >
                  Tertunda {waitingDays} hari
                </Badge>
              ) : null;
            })()
          ) : null}
          {row.pendingExpenses > 0 || row.pendingQrisSales > 0 ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              Menunggu cek:{" "}
              {row.pendingExpenses > 0 ? (
                <Link
                  href="/admin/persetujuan/pengeluaran"
                  className="font-semibold underline"
                >
                  pengeluaran {formatRupiah(row.pendingExpenses)}
                </Link>
              ) : null}
              {row.pendingExpenses > 0 && row.pendingQrisSales > 0 ? " & " : ""}
              {row.pendingQrisSales > 0 ? (
                <Link
                  href="/admin/persetujuan/qris"
                  className="font-semibold underline"
                >
                  QRIS {formatRupiah(row.pendingQrisSales)}
                </Link>
              ) : null}
            </p>
          ) : null}
          {row.notes ? (
            <p className="mt-0.5 text-xs break-words text-muted-foreground">
              Catatan shift: {row.notes}
            </p>
          ) : null}
          {row.settlementNote ? (
            <p className="mt-0.5 text-xs text-muted-foreground italic">
              “{row.settlementNote}”
            </p>
          ) : null}
          {row.settlementReopenReason ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              Dibuka kembali: {row.settlementReopenReason}
            </p>
          ) : null}
          <p className="mt-0.5 text-xs text-muted-foreground lg:hidden">
            Restock +{row.restockedQty} · Retur {row.physicalStockQty} · Waste{" "}
            {row.wasteQty}
            {row.uncountedStockItems === 0
              ? ` · selisih ${row.stockDifferenceQty > 0 ? "+" : ""}${row.stockDifferenceQty}`
              : ""}
          </p>
        </div>
      ),
    },
    {
      id: "finalObligation",
      header: "Wajib setor",
      align: "right",
      hideBelow: "md",
      cell: (row) => (
        <span className="font-semibold">{formatRupiah(row.finalObligation)}</span>
      ),
    },
    {
      id: "closingCash",
      header: status === "VERIFIED" ? "Setoran aktual" : "Kas dihitung",
      sortKey: "closingCash",
      sortFirst: "desc",
      align: "right",
      cell: (row) =>
        status === "VERIFIED" ? (
          <>
            <span className="font-bold">
              {formatRupiah(row.actualSettlement ?? 0)}
            </span>
            {row.settlementDifference !== null ? (
              <span
                className={cn(
                  "block text-xs font-semibold",
                  row.settlementDifference === 0
                    ? "text-leaf"
                    : "text-berry",
                )}
              >
                {row.settlementDifference === 0
                  ? "Pas"
                  : `Selisih ${formatRupiah(row.settlementDifference)}`}
              </span>
            ) : null}
          </>
        ) : (
          <>
            <span className="font-bold">
              {status === "INCOMPLETE"
                ? "Belum diisi"
                : formatRupiah(row.closingCash ?? 0)}
            </span>
            <span className="block text-xs text-muted-foreground">
              wajib {formatRupiah(row.finalObligation)}
            </span>
          </>
        ),
    },
    {
      id: "stockSummary",
      header: "Stok akhir",
      align: "right",
      hideBelow: "lg",
      cell: (row) => (
        <div className="text-xs">
          <p className="font-semibold text-ink">
            Restock +{row.restockedQty} · Retur {row.physicalStockQty}
          </p>
          <p className="text-muted-foreground">
            Waste {row.wasteQty} · sisa sistem {row.expectedRemainingQty}
          </p>
          {row.uncountedStockItems > 0 ? (
            <p className="font-semibold text-[#8a6107]">
              {row.uncountedStockItems} produk belum dihitung
            </p>
          ) : row.stockDifferenceQty === 0 ? (
            <p className="font-semibold text-leaf">Stok sesuai</p>
          ) : (
            <p className="font-semibold text-berry">
              Selisih {row.stockDifferenceQty > 0 ? "+" : ""}
              {row.stockDifferenceQty} pcs
            </p>
          )}
        </div>
      ),
    },
  ];
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SettlementApprovalPage({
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
  const tab =
    STATUS_TABS.find((t) => t.param === (rawStatus ?? null)) ?? STATUS_TABS[0];
  const state = parseTableParams(params, {
    sortKeys: SETTLEMENT_APPROVAL_SORT_KEYS,
    defaultSort: {
      key: "closedAt",
      dir: tab.value === "VERIFIED" ? "desc" : "asc",
    },
  });
  const [{ rows, total, totalClosingCash }, businessUnits] = await Promise.all([
    listSettlementApprovals(tab.value, state, businessUnitId),
    getCachedBusinessUnits(),
  ]);

  const columns = baseColumns(tab.value);
  const selectableRows =
    tab.value === "PENDING"
      ? rows.filter(
          (row) => row.pendingExpenses === 0 && row.pendingQrisSales === 0,
        )
      : rows;
  if (tab.value === "PENDING") {
    columns.unshift({
      id: "select",
      header: <BulkSelectAllCheckbox />,
      className: "w-10 pr-0",
      headerClassName: "w-10 pr-0",
      cell: (row) => {
        const blocked = row.pendingExpenses > 0 || row.pendingQrisSales > 0;
        return (
          <BulkSelectRowCheckbox
            id={row.id}
            label={`Pilih setoran ${row.staffName} · ${row.branchName}`}
            disabled={blocked}
            disabledTitle={
              blocked
                ? "Proses pengeluaran dan rekonsiliasi QRIS yang masih menunggu terlebih dahulu."
                : undefined
            }
          />
        );
      },
    });
    columns.push({
      id: "actions",
      header: "Verifikasi",
      align: "right",
      cell: (row) => (
        <SettlementReviewActions
          shiftId={row.id}
          staffName={row.staffName}
          branchName={row.branchName}
          openedAt={row.openedAt}
          closingCash={row.closingCash ?? 0}
          finalObligation={row.finalObligation}
          pendingExpenses={row.pendingExpenses}
          pendingQrisSales={row.pendingQrisSales}
          stockSummary={{
            restockedQty: row.restockedQty,
            physicalStockQty: row.physicalStockQty,
            wasteQty: row.wasteQty,
            expectedRemainingQty: row.expectedRemainingQty,
            stockDifferenceQty: row.stockDifferenceQty,
            uncountedStockItems: row.uncountedStockItems,
          }}
        />
      ),
    });
  } else if (tab.value === "INCOMPLETE") {
    columns.push({
      id: "actions",
      header: "Lengkapi",
      align: "right",
      cell: (row) => (
        <Link
          href={`/shifts/${row.id}`}
          className={buttonClass({
            size: "sm",
            className: "min-h-11 sm:min-h-9",
          })}
        >
          Lengkapi
        </Link>
      ),
    });
  } else if (canManageReversal) {
    columns.push({
      id: "actions",
      header: "Koreksi",
      align: "right",
      cell: (row) => (
        <ReopenSettlementActions
          shiftId={row.id}
          staffName={row.staffName}
          actualSettlement={row.actualSettlement ?? 0}
          finalObligation={row.finalObligation}
        />
      ),
    });
  }

  const table = (
    <DataTable
      title={
        tab.value === "PENDING"
          ? "Menunggu serah-terima setoran"
          : tab.value === "INCOMPLETE"
            ? "Shift lupa ditutup"
            : "Setoran terverifikasi"
      }
      description={
        tab.value === "INCOMPLETE"
          ? `${total} shift ditutup sistem jam 02.00. Isi uang tunai dan sisa barangnya.`
          : `${total} shift · kas terhitung ${formatRupiah(totalClosingCash)}`
      }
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
      search={{ placeholder: "Cari nama staff atau cabang" }}
      showPageSize
      empty={{
        icon: <Coins className="size-5" />,
        title:
          tab.value === "PENDING"
            ? "Semua setoran sudah diterima"
            : tab.value === "INCOMPLETE"
              ? "Tidak ada shift yang lupa ditutup"
              : "Belum ada setoran terverifikasi",
        description:
          tab.value === "PENDING"
            ? "Tidak ada shift selesai yang menunggu verifikasi setoran."
            : tab.value === "INCOMPLETE"
              ? "Shift yang ditutup sistem jam 02.00 akan muncul di sini."
              : "Data muncul setelah setoran shift diverifikasi.",
      }}
    />
  );

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Persetujuan"
        title="Terima setoran"
        description="Verifikasi uang kas fisik yang diserahkan staff dan periksa hasil hitung stok akhir shift. Setoran hanya dapat diverifikasi setelah semua pengeluaran dan QRIS shift selesai diperiksa."
      />
      {tab.value === "PENDING" ? (
        <BulkSelectionProvider
          selectableIds={selectableRows.map((row) => row.id)}
        >
          <SettlementBulkActions
            items={selectableRows.map((row) => ({
              id: row.id,
              staffName: row.staffName,
              branchName: row.branchName,
              businessUnitName: row.businessUnitName,
              closingCash: row.closingCash ?? 0,
              finalObligation: row.finalObligation,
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
