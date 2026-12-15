import { and, asc, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  outletRequestItems,
  outletRequests,
  products,
  rawMaterials,
  stockAllocations,
  users,
} from "@/db/schema";

/** Jumlah riwayat yang sudah selesai di halaman permintaan. */
const HISTORY_LIMIT = 60;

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

/** Permintaan yang masih berjalan, lalu riwayat terbaru yang sudah selesai. */
export async function listOutletRequests() {
  const requestedBy = alias(users, "outlet_requested_by");
  const handledBy = alias(users, "outlet_handled_by");
  const receivedBy = alias(users, "outlet_received_by");
  const isOpen = sql`${outletRequests.status} in ('PENDING', 'SENT', 'DISCREPANCY')`;

  const base = () =>
    db
      .select({
        id: outletRequests.id,
        status: outletRequests.status,
        branchId: outletRequests.branchId,
        branchName: branches.name,
        neededDate: outletRequests.neededDate,
        note: outletRequests.note,
        createdAt: outletRequests.createdAt,
        requestedByName: requestedBy.name,
        handledByName: handledBy.name,
        handledAt: outletRequests.handledAt,
        handleNote: outletRequests.handleNote,
        receivedByName: receivedBy.name,
        receivedAt: outletRequests.receivedAt,
        receiveNote: outletRequests.receiveNote,
        resolveNote: outletRequests.resolveNote,
      })
      .from(outletRequests)
      .innerJoin(branches, eq(branches.id, outletRequests.branchId))
      .leftJoin(requestedBy, eq(requestedBy.id, outletRequests.requestedById))
      .leftJoin(handledBy, eq(handledBy.id, outletRequests.handledById))
      .leftJoin(receivedBy, eq(receivedBy.id, outletRequests.receivedById));

  const [open, history] = await Promise.all([
    base().where(isOpen).orderBy(asc(outletRequests.createdAt)),
    base()
      .where(sql`not ${isOpen}`)
      .orderBy(desc(outletRequests.createdAt))
      .limit(HISTORY_LIMIT),
  ]);
  const rows = [...open, ...history];
  const items = await listItems(rows.map((row) => row.id));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    handledAt: row.handledAt?.toISOString() ?? null,
    receivedAt: row.receivedAt?.toISOString() ?? null,
    items: items.filter((item) => item.requestId === row.id),
  }));
}

export type OutletRequestRow = Awaited<
  ReturnType<typeof listOutletRequests>
>[number];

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

/** Paket dagangan yang belum dipakai, untuk mengingatkan kiriman ganda. */
export async function listPendingBranchAllocations(fromDate: string) {
  return db
    .select({
      branchId: stockAllocations.branchId,
      date: stockAllocations.allocationDate,
    })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.type, "INITIAL"),
        eq(stockAllocations.status, "PENDING"),
        gte(stockAllocations.allocationDate, fromDate),
      ),
    );
}
