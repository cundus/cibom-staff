import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  ne,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  outletRequestItems,
  outletRequests,
  products,
  rawMaterials,
  users,
} from "@/db/schema";
import type { TableState } from "@/lib/data-table";
import { jakartaDateKey } from "@/lib/format";
import { likePattern } from "./shared";

/** Jumlah riwayat yang sudah selesai di halaman permintaan. */
const HISTORY_LIMIT = 60;

const OPEN_OUTLET_REQUEST_STATUSES = ["PENDING", "SENT", "DISCREPANCY"] as const;

export const OUTLET_REQUEST_HISTORY_STATUSES = [
  "RECEIVED",
  "REJECTED",
  "NOT_NEEDED",
  "CANCELLED",
  "VOID",
] as const;
export type OutletRequestHistoryStatus =
  (typeof OUTLET_REQUEST_HISTORY_STATUSES)[number];

export const OUTLET_REQUEST_HISTORY_SORT_KEYS = [
  "createdAt",
  "neededDate",
  "handledAt",
  "branchName",
  "status",
] as const;
export type OutletRequestHistorySortKey =
  (typeof OUTLET_REQUEST_HISTORY_SORT_KEYS)[number];

const outletRequestedBy = alias(users, "outlet_requested_by");
const outletHandledBy = alias(users, "outlet_handled_by");
const outletReceivedBy = alias(users, "outlet_received_by");

const outletRequestColumns = {
  id: outletRequests.id,
  status: outletRequests.status,
  branchId: outletRequests.branchId,
  branchName: branches.name,
  neededDate: outletRequests.neededDate,
  note: outletRequests.note,
  createdAt: outletRequests.createdAt,
  requestedByName: outletRequestedBy.name,
  handledByName: outletHandledBy.name,
  handledAt: outletRequests.handledAt,
  handleNote: outletRequests.handleNote,
  receivedByName: outletReceivedBy.name,
  receivedAt: outletRequests.receivedAt,
  receiveNote: outletRequests.receiveNote,
  resolveNote: outletRequests.resolveNote,
};

/**
 * Biaya barang pendukung yang dibebankan ke cabang (rupiah) untuk satu baris
 * `outlet_request_items`. Dipakai laporan bersama {@link isChargedOutletRequest}.
 */
export const outletItemCost = sql<number>`round(coalesce(${outletRequestItems.finalQty}, ${outletRequestItems.sentQty}, 0)::numeric * ${outletRequestItems.unitCostCents} / 100)`;

/** Kiriman yang barangnya sudah keluar gudang dan tidak dibatalkan. */
export const isChargedOutletRequest = inArray(outletRequests.status, [
  "SENT",
  "DISCREPANCY",
  "RECEIVED",
]);

async function listItems(requestIds: string[]) {
  if (requestIds.length === 0) return [];
  const rows = await db
    .select({
      id: outletRequestItems.id,
      requestId: outletRequestItems.requestId,
      productId: outletRequestItems.productId,
      name: sql<string>`coalesce(${products.name}, ${rawMaterials.name})`,
      category: rawMaterials.category,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      requestedQty: outletRequestItems.requestedQty,
      sentQty: outletRequestItems.sentQty,
      receivedQty: outletRequestItems.receivedQty,
      finalQty: outletRequestItems.finalQty,
      /** Stok gudang barang pendukung; `null` untuk dagangan. */
      warehouseQty: rawMaterials.stockQty,
      hasCost: sql<boolean>`coalesce(${rawMaterials.avgUnitCostCents} > 0, true)`,
    })
    .from(outletRequestItems)
    .leftJoin(products, eq(products.id, outletRequestItems.productId))
    .leftJoin(
      rawMaterials,
      eq(rawMaterials.id, outletRequestItems.rawMaterialId),
    )
    .where(inArray(outletRequestItems.requestId, requestIds))
    .orderBy(
      sql`${outletRequestItems.productId} is null`,
      asc(rawMaterials.category),
      sql`coalesce(${products.name}, ${rawMaterials.name})`,
    );
  // Dagangan memakai pcs agar satu cara tampil berlaku untuk semua barang.
  return rows.map((row) => ({
    ...row,
    category: row.category ?? "",
    purchaseUnit: row.purchaseUnit ?? "pcs",
    usageUnit: row.usageUnit ?? "pcs",
    conversionFactor: row.conversionFactor ?? 1,
  }));
}

function outletRequestQuery() {
  return db
    .select(outletRequestColumns)
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .leftJoin(outletRequestedBy, eq(outletRequestedBy.id, outletRequests.requestedById))
    .leftJoin(outletHandledBy, eq(outletHandledBy.id, outletRequests.handledById))
    .leftJoin(outletReceivedBy, eq(outletReceivedBy.id, outletRequests.receivedById));
}

function outletRequestCountQuery() {
  return db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .leftJoin(outletRequestedBy, eq(outletRequestedBy.id, outletRequests.requestedById))
    .leftJoin(outletHandledBy, eq(outletHandledBy.id, outletRequests.handledById))
    .leftJoin(outletReceivedBy, eq(outletReceivedBy.id, outletRequests.receivedById));
}

function serializeOutletRequests<
  T extends {
    id: string;
    createdAt: Date;
    handledAt: Date | null;
    receivedAt: Date | null;
  },
>(rows: T[], items: Awaited<ReturnType<typeof listItems>>) {
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    items: items.filter((item) => item.requestId === row.id),
  }));
}

/** Permintaan yang masih berjalan, lalu riwayat terbaru yang sudah selesai. */
export async function listOutletRequests() {
  const isOpen = inArray(outletRequests.status, [
    ...OPEN_OUTLET_REQUEST_STATUSES,
  ]);
  const [open, history] = await Promise.all([
    outletRequestQuery().where(isOpen).orderBy(asc(outletRequests.createdAt)),
    outletRequestQuery()
      .where(not(isOpen))
      .orderBy(desc(outletRequests.createdAt))
      .limit(HISTORY_LIMIT),
  ]);
  const rows = [...open, ...history];
  const items = await listItems(rows.map((row) => row.id));

  return serializeOutletRequests(rows, items);
}

export type OutletRequestRow = Awaited<
  ReturnType<typeof listOutletRequests>
>[number];

/** Semua permintaan yang masih berjalan (tanpa batas), terlama dulu. */
export async function listOpenOutletRequests() {
  const rows = await outletRequestQuery()
    .where(
      inArray(outletRequests.status, [...OPEN_OUTLET_REQUEST_STATUSES]),
    )
    .orderBy(asc(outletRequests.createdAt));
  const items = await listItems(rows.map((row) => row.id));

  return serializeOutletRequests(rows, items);
}

function historySearchCondition(q: string) {
  const pattern = likePattern(q);
  return or(
    ilike(branches.name, pattern),
    ilike(outletRequestedBy.name, pattern),
    ilike(outletHandledBy.name, pattern),
    ilike(outletReceivedBy.name, pattern),
    ilike(outletRequests.note, pattern),
    ilike(outletRequests.handleNote, pattern),
    ilike(outletRequests.receiveNote, pattern),
    ilike(outletRequests.resolveNote, pattern),
  ) as SQL;
}

function historySortColumn(key: OutletRequestHistorySortKey) {
  switch (key) {
    case "neededDate":
      return outletRequests.neededDate;
    case "handledAt":
      return outletRequests.handledAt;
    case "branchName":
      return branches.name;
    case "status":
      return outletRequests.status;
    case "createdAt":
    default:
      return outletRequests.createdAt;
  }
}

/** Riwayat permintaan selesai dengan filter status, pencarian, dan halaman. */
export async function listOutletRequestHistory(
  table: TableState<OutletRequestHistorySortKey>,
  filters?: { status?: OutletRequestHistoryStatus },
) {
  const historyCondition = inArray(outletRequests.status, [
    ...OUTLET_REQUEST_HISTORY_STATUSES,
  ]);
  const statusCondition = filters?.status
    ? eq(outletRequests.status, filters.status)
    : historyCondition;
  const clauses: SQL[] = [statusCondition];
  if (table.q) clauses.push(historySearchCondition(table.q));
  const where = and(...clauses);
  const sortColumn = table.sort ? historySortColumn(table.sort) : null;
  const orderBy = sortColumn
    ? table.dir === "asc"
      ? asc(sortColumn)
      : desc(sortColumn)
    : desc(outletRequests.createdAt);

  const [rows, [totalRow], [totalHistoryRow]] = await Promise.all([
    outletRequestQuery()
      .where(where)
      .orderBy(orderBy)
      .limit(table.pageSize)
      .offset(table.offset),
    outletRequestCountQuery().where(where),
    outletRequestCountQuery().where(historyCondition),
  ]);

  const items = await listItems(rows.map((row) => row.id));

  return {
    rows: serializeOutletRequests(rows, items),
    total: totalRow?.count ?? 0,
    totalHistory: totalHistoryRow?.count ?? 0,
  };
}

/** Barang pendukung yang boleh diminta gerobak, tanpa stok dan harga. */
export async function listOutletMaterials() {
  return db
    .select({
      id: rawMaterials.id,
      name: rawMaterials.name,
      category: rawMaterials.category,
      businessUnitId: rawMaterials.businessUnitId,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
    })
    .from(rawMaterials)
    .where(
      and(
        eq(rawMaterials.isActive, true),
        eq(rawMaterials.isComplete, true),
        ne(rawMaterials.usedIn, "KITCHEN"),
      ),
    )
    .orderBy(asc(rawMaterials.category), asc(rawMaterials.name));
}

export type OutletMaterial = Awaited<
  ReturnType<typeof listOutletMaterials>
>[number];

/** Kiriman yang barang pendukungnya belum dicek staff. */
export async function listIncomingOutletDeliveries(branchId?: string) {
  const rows = await db
    .select({
      id: outletRequests.id,
      branchId: outletRequests.branchId,
      handledAt: outletRequests.handledAt,
      handleNote: outletRequests.handleNote,
    })
    .from(outletRequests)
    .where(
      and(
        eq(outletRequests.status, "SENT"),
        branchId ? eq(outletRequests.branchId, branchId) : undefined,
      ),
    )
    .orderBy(asc(outletRequests.handledAt));
  const items = await listItems(rows.map((row) => row.id));
  return rows
    .map((row) => ({
      ...row,
      handledAt: row.handledAt?.toISOString() ?? null,
      items: items.flatMap((item) =>
        item.requestId === row.id && !item.productId && item.sentQty
          ? [
              {
                id: item.id,
                name: item.name,
                category: item.category,
                purchaseUnit: item.purchaseUnit,
                usageUnit: item.usageUnit,
                conversionFactor: item.conversionFactor,
                sentQty: item.sentQty,
              },
            ]
          : [],
      ),
    }))
    .filter((row) => row.items.length > 0);
}

export type IncomingOutletDelivery = Awaited<
  ReturnType<typeof listIncomingOutletDeliveries>
>[number];

/** Permintaan terakhir milik satu staff untuk ditampilkan di beranda. */
export async function getLatestOutletRequest(staffId: string) {
  const [row] = await db
    .select({
      status: outletRequests.status,
      neededDate: outletRequests.neededDate,
      branchName: branches.name,
      handleNote: outletRequests.handleNote,
    })
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .where(
      and(
        eq(outletRequests.requestedById, staffId),
        ne(outletRequests.status, "CANCELLED"),
      ),
    )
    .orderBy(desc(outletRequests.createdAt))
    .limit(1);
  return row ?? null;
}

/** `true` bila barang untuk shift ini sudah dikirim (shift dibuka kembali). */
export async function hasSentOutletRequest(shiftId: string) {
  const [row] = await db
    .select({ id: outletRequests.id })
    .from(outletRequests)
    .where(and(eq(outletRequests.shiftId, shiftId), isChargedOutletRequest))
    .limit(1);
  return Boolean(row);
}

/** Ada barang gudang di permintaan ini; dagangan disiapkan dapur. */
export const outletRequestHasMaterial = sql<boolean>`exists (
  select 1 from outlet_request_items wanted
  where wanted.request_id = ${outletRequests.id} and wanted.raw_material_id is not null
)`;

/**
 * Dagangan yang diminta gerobak dan belum dicatat dapur di Serah terima. Hanya
 * bahan isian: stok dapur baru berkurang lewat serah terimanya.
 */
export async function listRequestedProducts() {
  const today = jakartaDateKey();
  const rows = await db
    .select({
      id: outletRequests.id,
      branchId: outletRequests.branchId,
      branchName: branches.name,
      neededDate: outletRequests.neededDate,
      note: outletRequests.note,
      createdAt: outletRequests.createdAt,
      requestedByName: outletRequestedBy.name,
    })
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .leftJoin(outletRequestedBy, eq(outletRequestedBy.id, outletRequests.requestedById))
    .where(
      and(
        inArray(outletRequests.status, ["PENDING", "SENT"]),
        isNull(outletRequests.allocationId),
        gte(outletRequests.neededDate, today),
        sql`not exists (
          select 1 from stock_handovers written
          where written.branch_id = ${outletRequests.branchId}
            and written.status <> 'CANCELLED'
            and written.created_at > ${outletRequests.createdAt}
        )`,
      ),
    )
    .orderBy(asc(outletRequests.neededDate), asc(branches.name));
  const items = await listItems(rows.map((row) => row.id));
  return rows
    .map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      items: items.flatMap((item) =>
        item.requestId === row.id && item.productId
          ? [
              {
                productId: item.productId,
                productName: item.name,
                qty: item.requestedQty,
              },
            ]
          : [],
      ),
    }))
    .filter((row) => row.items.length > 0);
}

export type RequestedProducts = Awaited<
  ReturnType<typeof listRequestedProducts>
>[number];
