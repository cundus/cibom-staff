import type { Metadata } from "next";
import Link from "next/link";
import { PackageOpen } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { requirePermission } from "@/lib/auth";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import {
  formatDate,
  formatDateTime,
  formatNumber,
  jakartaDateKey,
} from "@/lib/format";
import { formatOutletQty } from "@/lib/inventory";
import { OUTLET_REQUEST_STATUS } from "@/lib/outlet-requests";
import { hasPermission } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import {
  listOpenOutletRequests,
  listOutletMaterials,
  listOutletRequestHistory,
  listPendingBranchAllocations,
  OUTLET_REQUEST_HISTORY_SORT_KEYS,
  type OutletRequestHistoryStatus,
  type OutletRequestRow,
} from "@/queries/outlet-requests";
import {
  getCachedBranchOptions,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { getKitchenStockSummary } from "@/queries/production-batches";
import { OutletRequestBoard, type BoardTab } from "./outlet-request-board";

export const metadata: Metadata = {
  title: "Permintaan gerobak",
};

const PATHNAME = "/admin/produksi/permintaan-gerobak";

const TAB_PARAMS = {
  selisih: "DISCREPANCY",
  menunggu: "PENDING",
  dikirim: "SENT",
  riwayat: "HISTORY",
} as const satisfies Record<string, BoardTab>;

type TabParam = keyof typeof TAB_PARAMS;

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
  { label: "Sudah diterima", param: "diterima", value: "RECEIVED" },
  { label: "Ditolak", param: "ditolak", value: "REJECTED" },
  { label: "Tidak butuh", param: "tidak-butuh", value: "NOT_NEEDED" },
  { label: "Diganti", param: "diganti", value: "CANCELLED" },
  { label: "Dibatalkan", param: "dibatalkan", value: "VOID" },
] as const satisfies readonly {
  label: string;
  param: string | null;
  value: OutletRequestHistoryStatus | null;
}[];

const HISTORY_EMPTY_COPY: Record<
  OutletRequestHistoryStatus | "ALL",
  { title: string; description: string }
> = {
  ALL: {
    title: "Belum ada riwayat permintaan",
    description: "Permintaan yang sudah selesai akan tampil di sini.",
  },
  RECEIVED: {
    title: "Belum ada yang diterima",
    description: "Permintaan yang sudah dicek dan sesuai staff tampil di sini.",
  },
  REJECTED: {
    title: "Belum ada yang ditolak",
    description: "Permintaan yang ditolak gudang tampil di sini.",
  },
  NOT_NEEDED: {
    title: "Tidak ada yang tidak butuh barang",
    description: "Permintaan tanpa kebutuhan barang tampil di sini.",
  },
  CANCELLED: {
    title: "Belum ada yang diganti",
    description: "Permintaan yang diganti permintaan baru tampil di sini.",
  },
  VOID: {
    title: "Belum ada kiriman dibatalkan",
    description: "Kiriman yang dibatalkan gudang tampil di sini.",
  },
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function historyColumns(): DataTableColumn<OutletRequestRow>[] {
  return [
    {
      id: "branch",
      header: "Cabang",
      sortKey: "branchName",
      className: "whitespace-normal",
      cell: (row) => (
        <div className="min-w-0">
          <p className="font-semibold break-words">{row.branchName}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            Diminta {row.requestedByName ?? "akun dihapus"} ·{" "}
            {formatDateTime(row.createdAt)}
          </p>
        </div>
      ),
    },
    {
      id: "neededDate",
      header: "Untuk tanggal",
      sortKey: "neededDate",
      hideBelow: "sm",
      cell: (row) => formatDate(`${row.neededDate}T12:00:00+07:00`),
    },
    {
      id: "status",
      header: "Status",
      sortKey: "status",
      cell: (row) => {
        const status = OUTLET_REQUEST_STATUS[row.status];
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
            {row.items.map((item) => {
              const qty =
                item.finalQty ?? item.sentQty ?? item.requestedQty;
              const diff =
                item.receivedQty !== null &&
                item.receivedQty !== item.sentQty
                  ? `Dikirim ${formatOutletQty(item.sentQty ?? 0, item)} · Diterima ${formatOutletQty(item.receivedQty, item)}`
                  : null;
              return (
                <li key={item.id}>
                  <span className="font-medium">{item.name}</span>{" "}
                  <span className="font-semibold">
                    {formatOutletQty(qty, item)}
                  </span>
                  {diff ? (
                    <span className="block text-xs text-muted-foreground">
                      {diff}
                    </span>
                  ) : null}
                </li>
              );
            })}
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
          row.note ||
            row.handledAt ||
            row.handleNote ||
            row.receivedAt ||
            row.receiveNote ||
            row.resolveNote,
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
            {row.note ? <p>Catatan staff: {row.note}</p> : null}
            {row.handledAt ? (
              <p>
                {closed ? "Ditutup" : "Dikirim"}{" "}
                {row.handledByName ?? "akun dihapus"},{" "}
                {formatDateTime(row.handledAt)}
                {row.handleNote ? `: ${row.handleNote}` : ""}
              </p>
            ) : null}
            {row.receivedAt ? (
              <p>
                Dicek {row.receivedByName ?? "akun dihapus"},{" "}
                {formatDateTime(row.receivedAt)}
                {row.receiveNote ? `: ${row.receiveNote}` : ""}
              </p>
            ) : null}
            {row.resolveNote ? (
              <p>Keputusan selisih: {row.resolveNote}</p>
            ) : null}
          </div>
        );
      },
    },
  ];
}

export default async function OutletRequestPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("inventory:manage");
  const today = jakartaDateKey();
  const params = await searchParams;
  const rawStatus = firstValue(params.status);
  const activeHistoryFilter =
    HISTORY_STATUS_FILTERS.find((filter) => filter.param === (rawStatus ?? null)) ??
    HISTORY_STATUS_FILTERS[0];
  const tableState = parseTableParams(params, {
    sortKeys: OUTLET_REQUEST_HISTORY_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
  });

  const [
    openRequests,
    history,
    branches,
    products,
    materials,
    productStock,
    allocations,
  ] = await Promise.all([
    listOpenOutletRequests(),
    listOutletRequestHistory(tableState, {
      status: activeHistoryFilter.value ?? undefined,
    }),
    getCachedBranchOptions(),
    getCachedProductOptions(),
    listOutletMaterials(),
    getKitchenStockSummary(),
    listPendingBranchAllocations(today),
  ]);

  const rawTab = firstValue(params.tab);
  const tabParam = (Object.keys(TAB_PARAMS) as TabParam[]).find(
    (key) => key === rawTab,
  );
  const hasHistoryParams = HISTORY_QUERY_KEYS.some(
    (key) => firstValue(params[key]) !== undefined,
  );
  const activeTab: BoardTab = tabParam
    ? TAB_PARAMS[tabParam]
    : hasHistoryParams
      ? "HISTORY"
      : (["DISCREPANCY", "PENDING", "SENT"] as const).find((status) =>
          openRequests.some((request) => request.status === status),
        ) ?? "PENDING";

  const tabHrefs: Record<BoardTab, string> = {
    DISCREPANCY: tableHref(PATHNAME, {}, { tab: "selisih" }),
    PENDING: tableHref(PATHNAME, {}, { tab: "menunggu" }),
    SENT: tableHref(PATHNAME, {}, { tab: "dikirim" }),
    HISTORY: tableHref(PATHNAME, {}, { tab: "riwayat" }),
  };

  const historyEmptyCopy =
    HISTORY_EMPTY_COPY[activeHistoryFilter.value ?? "ALL"];
  const historyContent = (
    <DataTable
      title="Riwayat permintaan gerobak"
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
                href={tableHref(PATHNAME, params, {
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
      columns={historyColumns()}
      rows={history.rows}
      total={history.total}
      state={tableState}
      pathname={PATHNAME}
      searchParams={params}
      getRowKey={(row) => row.id}
      search={{ placeholder: "Cari cabang, staff, atau catatan" }}
      showPageSize
      empty={{
        icon: <PackageOpen className="size-5" />,
        title: historyEmptyCopy.title,
        description: historyEmptyCopy.description,
      }}
    />
  );

  return (
    <OutletRequestBoard
      openRequests={openRequests}
      historyTotal={history.totalHistory}
      historyContent={historyContent}
      activeTab={activeTab}
      tabHrefs={tabHrefs}
      branches={branches}
      products={products}
      materials={materials}
      productStock={Object.fromEntries(
        productStock.map((row) => [row.productId, row.totalQty]),
      )}
      pendingAllocations={allocations}
      today={today}
      canSend={hasPermission(user.role, "approvals:manage", user.permissions)}
    />
  );
}
