import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  kitchenRequestItems,
  kitchenRequests,
  rawMaterials,
  users,
} from "@/db/schema";

/** Jumlah riwayat yang sudah diproses di halaman permintaan. */
const HISTORY_LIMIT = 50;

/** Semua permintaan yang menunggu, lalu riwayat terbaru yang sudah diproses. */
export async function listKitchenRequests() {
  const requestedBy = alias(users, "kitchen_requested_by");
  const handledBy = alias(users, "kitchen_handled_by");
  const isPending = sql`${kitchenRequests.status} = 'PENDING'`;

  const base = () =>
    db
      .select({
        id: kitchenRequests.id,
        status: kitchenRequests.status,
        note: kitchenRequests.note,
        createdAt: kitchenRequests.createdAt,
        requestedByName: requestedBy.name,
        handledByName: handledBy.name,
        handledAt: kitchenRequests.handledAt,
        handleNote: kitchenRequests.handleNote,
      })
      .from(kitchenRequests)
      .leftJoin(requestedBy, eq(requestedBy.id, kitchenRequests.requestedById))
      .leftJoin(handledBy, eq(handledBy.id, kitchenRequests.handledById));

  const [pending, history] = await Promise.all([
    base().where(isPending).orderBy(asc(kitchenRequests.createdAt)),
    base()
      .where(sql`not ${isPending}`)
      .orderBy(desc(kitchenRequests.createdAt))
      .limit(HISTORY_LIMIT),
  ]);
  const rows = [...pending, ...history];
  if (rows.length === 0) return [];

  const itemRows = await db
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
    .where(
      inArray(
        kitchenRequestItems.requestId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(rawMaterials.name));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    items: itemRows.filter((item) => item.requestId === row.id),
  }));
}

export type KitchenRequestRow = Awaited<
  ReturnType<typeof listKitchenRequests>
>[number];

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
