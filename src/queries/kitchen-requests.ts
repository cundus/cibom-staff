import { and, asc, desc, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  doughMaterials,
  kitchenRequestItems,
  kitchenRequests,
  rawMaterials,
  users,
} from "@/db/schema";
import type { TableState } from "@/lib/data-table";
import { likePattern } from "./shared";

const recordedBy = alias(users, "kitchen_requested_by");
const voidedBy = alias(users, "kitchen_handled_by");

/** Riwayat barang gudang yang dipakai dapur, terbaru dulu. */
export async function listKitchenUsages(table: TableState<"createdAt">) {
  const pattern = table.q ? likePattern(table.q) : null;
  const where = and(
    inArray(kitchenRequests.status, ["SENT", "VOID"]),
    pattern
      ? or(
          ilike(recordedBy.name, pattern),
          ilike(kitchenRequests.note, pattern),
          sql`exists (
            select 1 from ${kitchenRequestItems}
            inner join ${rawMaterials} on ${rawMaterials.id} = ${kitchenRequestItems.rawMaterialId}
            where ${kitchenRequestItems.requestId} = ${kitchenRequests.id}
              and ${rawMaterials.name} ilike ${pattern}
          )`,
        )
      : undefined,
  );
  const [rows, [totalRow]] = await Promise.all([
    db
      .select({
        id: kitchenRequests.id,
        status: kitchenRequests.status,
        note: kitchenRequests.note,
        createdAt: kitchenRequests.createdAt,
        recordedByName: recordedBy.name,
        voidedByName: voidedBy.name,
        voidReason: kitchenRequests.handleNote,
      })
      .from(kitchenRequests)
      .leftJoin(recordedBy, eq(recordedBy.id, kitchenRequests.requestedById))
      .leftJoin(voidedBy, eq(voidedBy.id, kitchenRequests.handledById))
      .where(where)
      .orderBy(
        table.dir === "asc"
          ? asc(kitchenRequests.createdAt)
          : desc(kitchenRequests.createdAt),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(kitchenRequests)
      .leftJoin(recordedBy, eq(recordedBy.id, kitchenRequests.requestedById))
      .where(where),
  ]);
  const items =
    rows.length === 0
      ? []
      : await db
          .select({
            requestId: kitchenRequestItems.requestId,
            rawMaterialId: kitchenRequestItems.rawMaterialId,
            name: rawMaterials.name,
            usageUnit: rawMaterials.usageUnit,
            purchaseUnit: rawMaterials.purchaseUnit,
            conversionFactor: rawMaterials.conversionFactor,
            qty: kitchenRequestItems.requestedQty,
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

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      items: items.filter((item) => item.requestId === row.id),
    })),
    total: totalRow?.count ?? 0,
  };
}

export type KitchenUsageRow = Awaited<
  ReturnType<typeof listKitchenUsages>
>["rows"][number];

/**
 * Barang yang boleh dicatat sebagai pemakaian dapur, tanpa nominal harga.
 * Bahan produksi tidak ikut: stoknya dipotong lewat Catat produksi.
 */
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
      hasPrice: sql<boolean>`${rawMaterials.avgUnitCostCents} > 0`,
    })
    .from(rawMaterials)
    .where(
      and(
        eq(rawMaterials.isActive, true),
        eq(rawMaterials.isComplete, true),
        ne(rawMaterials.usedIn, "OUTLET"),
        ne(rawMaterials.category, "MAIN"),
        sql`not exists (
          select 1 from ${doughMaterials}
          where ${doughMaterials.rawMaterialId} = ${rawMaterials.id}
        )`,
      ),
    )
    .orderBy(asc(rawMaterials.category), asc(rawMaterials.name));
}

export type KitchenMaterial = Awaited<
  ReturnType<typeof listKitchenMaterials>
>[number];
