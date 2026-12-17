import Link from "next/link";
import { PackageOpen } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import {
  VoidKitchenDeliveryButton,
  type KitchenBoardTab,
} from "@/components/kitchen-request-board";
import { Badge } from "@/components/ui/badge";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
  type TableState,
} from "@/lib/data-table";
import { formatDateTime, formatNumber } from "@/lib/format";
import { formatStockQty } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import {
  KITCHEN_REQUEST_HISTORY_SORT_KEYS,
  type KitchenRequestHistorySortKey,
  type KitchenRequestHistoryStatus,
  type KitchenRequestRow,
} from "@/queries/kitchen-requests";

const HISTORY_QUERY_KEYS = [
  "status",
  "q",
  "page",
  "size",
  "sort",
  "dir",
] as const;

const HISTORY_STATUS_FILTERS = [
  { label: "Semua", param: null, value: null },
  { label: "Sudah dikirim", param: "dikirim", value: "SENT" },
  { label: "Ditolak", param: "ditolak", value: "REJECTED" },
  { label: "Dibatalkan", param: "dibatalkan", value: "CANCELLED" },
  { label: "Kiriman dibatalkan", param: "void", value: "VOID" },
] as const satisfies readonly {
  label: string;
  param: string | null;
  value: KitchenRequestHistoryStatus | null;
}[];

export type KitchenHistoryStatusFilter =
  (typeof HISTORY_STATUS_FILTERS)[number];

const HISTORY_EMPTY_COPY: Record<
  KitchenRequestHistoryStatus | "ALL",
  { title: string; description: string }
> = {
  ALL: {
    title: "Belum ada riwayat permintaan",
    description: "Permintaan yang sudah selesai akan tampil di sini.",
  },
  SENT: {
    title: "Belum ada yang dikirim",
    description: "Permintaan yang sudah dikirim gudang tampil di sini.",
  },
  REJECTED: {
    title: "Belum ada yang ditolak",
    description: "Permintaan yang ditolak gudang tampil di sini.",
  },
  CANCELLED: {
    title: "Belum ada yang dibatalkan",
    description: "Permintaan yang dibatalkan dapur tampil di sini.",
  },
  VOID: {
    title: "Belum ada kiriman dibatalkan",
    description: "Kiriman yang dibatalkan gudang tampil di sini.",
  },
};

const KITCHEN_REQUEST_STATUS: Record<
  KitchenRequestRow["status"],
  { label: string; tone: "warning" | "success" | "danger" | "neutral" }
> = {
  PENDING: { label: "Menunggu gudang", tone: "warning" },
  SENT: { label: "Sudah dikirim", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
  CANCELLED: { label: "Dibatalkan", tone: "neutral" },
  VOID: { label: "Kiriman dibatalkan", tone: "neutral" },
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export function parseKitchenRequestPageParams(
  params: RawSearchParams,
  pathname: string,
) {
  const rawTab = firstValue(params.tab);
  const tabParam: KitchenBoardTab | null =
    rawTab === "menunggu"
      ? "PENDING"
      : rawTab === "riwayat"
        ? "HISTORY"
        : null;
  const hasHistoryParams = HISTORY_QUERY_KEYS.some(
    (key) => firstValue(params[key]) !== undefined,
  );
  const activeTab: KitchenBoardTab =
    tabParam ?? (hasHistoryParams ? "HISTORY" : "PENDING");

  const tabHrefs: Record<KitchenBoardTab, string> = {
    PENDING: tableHref(pathname, {}, { tab: "menunggu" }),
    HISTORY: tableHref(pathname, {}, { tab: "riwayat" }),
  };

  const rawStatus = firstValue(params.status);
  const activeHistoryFilter =
    HISTORY_STATUS_FILTERS.find(
      (filter) => filter.param === (rawStatus ?? null),
    ) ?? HISTORY_STATUS_FILTERS[0];

  const tableState = parseTableParams(params, {
    sortKeys: KITCHEN_REQUEST_HISTORY_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
  });

  return { activeTab, tabHrefs, tableState, activeHistoryFilter };
}

function historyColumns({
  side,
  canOperate,
}: {
  side: "KITCHEN" | "WAREHOUSE";
  canOperate: boolean;
}): DataTableColumn<KitchenRequestRow>[] {
  const columns: DataTableColumn<KitchenRequestRow>[] = [
    {
      id: "requestedBy",
      header: "Peminta",
      sortKey: "requestedByName",
      className: "whitespace-normal",
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-semibold break-words">
            {row.requestedByName ?? "Akun dihapus"}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            {formatDateTime(row.createdAt)}
          </p>
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      cell: (row) => {
        const status = KITCHEN_REQUEST_STATUS[row.status];
        return <Badge tone={status.tone}>{status.label}</Badge>;
      },
    },
    {
      id: "items",
      header: "Barang",
      className: "whitespace-normal",
      cell: (row) => {
        if (row.items.length === 0) {
          return <span className="text-muted-foreground">—</span>;
        }
        return (
          <ul className="space-y-1">
            {row.items.map((item) => (
              <li key={item.rawMaterialId}>
                <span className="font-medium">{item.name}</span>{" "}
                <span className="font-semibold">
                  {formatStockQty(
                    item.sentQty ?? item.requestedQty,
                    item.conversionFactor,
                    item.usageUnit,
                    item.purchaseUnit,
                  )}
                </span>
                {item.sentQty !== null &&
                item.sentQty !== item.requestedQty ? (
                  <span className="block text-xs text-muted-foreground">
                    Diminta{" "}
                    {formatStockQty(
                      item.requestedQty,
                      item.conversionFactor,
                      item.usageUnit,
                      item.purchaseUnit,
                    )}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        );
      },
    },
    {
      id: "notes",
      header: "Keterangan",
      sortKey: "handledAt",
      hideBelow: "md",
      className: "whitespace-normal max-w-xs",
      cell: (row) => {
        const hasContent = Boolean(
          row.note || row.handledAt || row.handleNote,
        );
        if (!hasContent) {
          return <span className="text-muted-foreground">—</span>;
        }
        const closed =
          row.status === "REJECTED" ||
          row.status === "VOID" ||
          row.status === "CANCELLED";
        return (
          <div className="space-y-1 text-xs leading-relaxed text-muted-foreground">
            {row.note ? <p>Catatan dapur: {row.note}</p> : null}
            {row.handledAt ? (
              <p>
                {closed ? "Ditutup" : "Dikirim"}{" "}
                {row.handledByName ?? "Akun dihapus"},{" "}
                {formatDateTime(row.handledAt)}
                {row.handleNote ? `: ${row.handleNote}` : ""}
              </p>
            ) : null}
          </div>
        );
      },
    },
  ];

  if (side === "WAREHOUSE" && canOperate) {
    columns.push({
      id: "actions",
      header: "Aksi",
      align: "right",
      cell: (row) =>
        row.status === "SENT" ? (
          <VoidKitchenDeliveryButton requestId={row.id} />
        ) : null,
    });
  }

  return columns;
}

export function KitchenRequestHistoryTable({
  side,
  canOperate,
  history,
  tableState,
  activeHistoryFilter,
  pathname,
  params,
}: {
  side: "KITCHEN" | "WAREHOUSE";
  canOperate: boolean;
  history: {
    rows: KitchenRequestRow[];
    total: number;
    totalHistory: number;
  };
  tableState: TableState<KitchenRequestHistorySortKey>;
  activeHistoryFilter: KitchenHistoryStatusFilter;
  pathname: string;
  params: RawSearchParams;
}) {
  const historyEmptyCopy =
    HISTORY_EMPTY_COPY[activeHistoryFilter.value ?? "ALL"];

  return (
    <DataTable
      title={
        side === "KITCHEN"
          ? "Riwayat minta barang"
          : "Riwayat permintaan dapur"
      }
      description={
        activeHistoryFilter.value === null
          ? `${formatNumber(history.total)} permintaan`
          : `${formatNumber(history.total)} permintaan · ${activeHistoryFilter.label}`
      }
      actions={
        <div className="flex flex-wrap rounded-full border border-line bg-white p-0.5">
          {HISTORY_STATUS_FILTERS.map((filter) => {
            const active = filter.value === activeHistoryFilter.value;
            return (
              <Link
                key={filter.label}
                href={tableHref(pathname, params, {
                  tab: "riwayat",
                  status: filter.param,
                  [tableState.keys.page]: null,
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
                {filter.label}
              </Link>
            );
          })}
        </div>
      }
      columns={historyColumns({ side, canOperate })}
      rows={history.rows}
      total={history.total}
      state={tableState}
      pathname={pathname}
      searchParams={params}
      getRowKey={(row) => row.id}
      search={{ placeholder: "Cari peminta, petugas, atau catatan" }}
      showPageSize
      empty={{
        icon: <PackageOpen className="size-5" />,
        title: historyEmptyCopy.title,
        description: historyEmptyCopy.description,
      }}
    />
  );
}
