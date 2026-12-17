import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  ne,
  not,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  kitchenRequestItems,
  kitchenRequests,
  rawMaterials,
  users,
} from "@/db/schema";
import type { TableState } from "@/lib/data-table";
import { likePattern } from "./shared";

/** Jumlah riwayat yang sudah diproses di halaman permintaan. */
const HISTORY_LIMIT = 50;

export const KITCHEN_REQUEST_HISTORY_STATUSES = [
  "SENT",
  "REJECTED",
  "CANCELLED",
  "VOID",
] as const;
export type KitchenRequestHistoryStatus =
  (typeof KITCHEN_REQUEST_HISTORY_STATUSES)[number];

export const KITCHEN_REQUEST_HISTORY_SORT_KEYS = [
  "createdAt",
  "handledAt",
  "requestedByName",
  "status",
] as const;
export type KitchenRequestHistorySortKey =
  (typeof KITCHEN_REQUEST_HISTORY_SORT_KEYS)[number];

const requestedBy = alias(users, "kitchen_requested_by");
const handledBy = alias(users, "kitchen_handled_by");

const kitchenRequestColumns = {
  id: kitchenRequests.id,
  status: kitchenRequests.status,
  note: kitchenRequests.note,
  createdAt: kitchenRequests.createdAt,
  requestedByName: requestedBy.name,
  handledByName: handledBy.name,
  handledAt: kitchenRequests.handledAt,
  handleNote: kitchenRequests.handleNote,
};

async function listItems(requestIds: string[]) {
  if (requestIds.length === 0) return [];
  return db
    .select({
      requestId: kitchenRequestItems.requestId,
      rawMaterialId: kitchenRequestItems.rawMaterialId,
      name: rawMaterials.name,
      usageUnit: rawMaterials.usageUnit,
      purchaseUnit: rawMaterials.purchaseUnit,
      conversionFactor: rawMaterials.conversionFactor,
      requestedQty: kitchenRequestItems.requestedQty,
      sentQty: kitchenRequestItems.sentQty,
      warehouseQty: rawMaterials.stockQty,
    })
    .from(kitchenRequestItems)
    .innerJoin(
      rawMaterials,
      eq(rawMaterials.id, kitchenRequestItems.rawMaterialId),
    )
    .where(inArray(kitchenRequestItems.requestId, requestIds))
    .orderBy(asc(rawMaterials.name));
}

function kitchenRequestQuery() {
  return db
    .select(kitchenRequestColumns)
    .from(kitchenRequests)
    .leftJoin(requestedBy, eq(requestedBy.id, kitchenRequests.requestedById))
    .leftJoin(handledBy, eq(handledBy.id, kitchenRequests.handledById));
}

function kitchenRequestCountQuery() {
  return db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(kitchenRequests)
    .leftJoin(requestedBy, eq(requestedBy.id, kitchenRequests.requestedById))
    .leftJoin(handledBy, eq(handledBy.id, kitchenRequests.handledById));
}

function serializeKitchenRequests<
  T extends {
    id: string;
    createdAt: Date;
    handledAt: Date | null;
  },
>(rows: T[], items: Awaited<ReturnType<typeof listItems>>) {
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    items: items.filter((item) => item.requestId === row.id),
  }));
}

/** Semua permintaan yang menunggu, lalu riwayat terbaru yang sudah diproses. */
export async function listKitchenRequests() {
  const isPending = eq(kitchenRequests.status, "PENDING");
  const [pending, history] = await Promise.all([
    kitchenRequestQuery()
      .where(isPending)
      .orderBy(asc(kitchenRequests.createdAt)),
    kitchenRequestQuery()
      .where(not(isPending))
      .orderBy(desc(kitchenRequests.createdAt))
      .limit(HISTORY_LIMIT),
  ]);
  const rows = [...pending, ...history];
  const items = await listItems(rows.map((row) => row.id));

  return serializeKitchenRequests(rows, items);
}

export type KitchenRequestRow = Awaited<
  ReturnType<typeof listKitchenRequests>
>[number];

/** Semua permintaan yang masih menunggu gudang, terlama dulu. */
export async function listPendingKitchenRequests(): Promise<
  KitchenRequestRow[]
> {
  const rows = await kitchenRequestQuery()
    .where(eq(kitchenRequests.status, "PENDING"))
    .orderBy(asc(kitchenRequests.createdAt));
  const items = await listItems(rows.map((row) => row.id));

  return serializeKitchenRequests(rows, items);
}

function historySearchCondition(q: string) {
  const pattern = likePattern(q);
  return or(
    ilike(requestedBy.name, pattern),
    ilike(handledBy.name, pattern),
    ilike(kitchenRequests.note, pattern),
    ilike(kitchenRequests.handleNote, pattern),
  ) as SQL;
}

function historySortColumn(key: KitchenRequestHistorySortKey) {
  switch (key) {
    case "handledAt":
      return kitchenRequests.handledAt;
    case "requestedByName":
      return requestedBy.name;
    case "status":
      return kitchenRequests.status;
    case "createdAt":
    default:
      return kitchenRequests.createdAt;
  }
}

/** Riwayat permintaan selesai dengan filter status, pencarian, dan halaman. */
export async function listKitchenRequestHistory(
  table: TableState<KitchenRequestHistorySortKey>,
  filters?: { status?: KitchenRequestHistoryStatus },
) {
  const historyCondition = inArray(kitchenRequests.status, [
    ...KITCHEN_REQUEST_HISTORY_STATUSES,
  ]);
  const statusCondition = filters?.status
    ? eq(kitchenRequests.status, filters.status)
    : historyCondition;
  const clauses: SQL[] = [statusCondition];
  if (table.q) clauses.push(historySearchCondition(table.q));
  const where = and(...clauses);
  const sortColumn = table.sort ? historySortColumn(table.sort) : null;
  const orderBy = sortColumn
    ? table.dir === "asc"
      ? asc(sortColumn)
      : desc(sortColumn)
    : desc(kitchenRequests.createdAt);

  const [rows, [totalRow], [totalHistoryRow]] = await Promise.all([
    kitchenRequestQuery()
      .where(where)
      .orderBy(orderBy)
      .limit(table.pageSize)
      .offset(table.offset),
    kitchenRequestCountQuery().where(where),
    kitchenRequestCountQuery().where(historyCondition),
  ]);

  const items = await listItems(rows.map((row) => row.id));

  return {
    rows: serializeKitchenRequests(rows, items),
    total: totalRow?.count ?? 0,
    totalHistory: totalHistoryRow?.count ?? 0,
  };
}

/** Barang yang boleh diminta dapur beserta stoknya, tanpa nominal harga. */
export async function listKitchenMaterials() {
  return db
    .select({
      id: rawMaterials.id,
      name: rawMaterials.name,
      category: rawMaterials.category,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      stockQty: rawMaterials.stockQty,
      kitchenStockQty: rawMaterials.kitchenStockQty,
    })
    .from(rawMaterials)
    .where(
      and(
        eq(rawMaterials.isActive, true),
        eq(rawMaterials.isComplete, true),
        ne(rawMaterials.usedIn, "OUTLET"),
      ),
    )
    .orderBy(asc(rawMaterials.category), asc(rawMaterials.name));
}

export type KitchenMaterial = Awaited<
  ReturnType<typeof listKitchenMaterials>
>[number];
