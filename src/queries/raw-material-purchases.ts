import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  businessUnits,
  rawMaterialPurchaseItems,
  rawMaterialPurchases,
  rawMaterials,
  users,
} from "@/db/schema";

export type PurchaseStatus = "ACTIVE" | "VOID";

export type RawMaterialPurchaseFilters = {
  /** Tanggal nota (YYYY-MM-DD, WIB). Kosong berarti tanpa batas. */
  fromKey?: string;
  toKey?: string;
  /** `undefined` = semua unit, `null` = nota lintas usaha / umum. */
  businessUnitId?: string | null;
  status?: PurchaseStatus;
  /** Pencarian supplier atau catatan nota. */
  q?: string;
  page?: number;
  pageSize?: number;
};

export type RawMaterialPurchaseItemRow = {
  id: string;
  rawMaterialId: string;
  rawMaterialName: string;
  purchaseUnit: string;
  usageUnit: string;
  purchaseQty: number;
  usageQty: number;
  totalCost: number;
  unitCostCents: number;
};

export type RawMaterialPurchaseRow = {
  id: string;
  purchaseDate: string;
  supplierName: string | null;
  businessUnitId: string | null;
  businessUnitName: string | null;
  businessUnitCode: string | null;
  paymentMethod: "CASH" | "TRANSFER" | "QRIS";
  totalAmount: number;
  receiptPhotoKey: string | null;
  financeEntryId: string | null;
  note: string | null;
  status: PurchaseStatus;
  voidedAt: string | null;
  voidReason: string | null;
  createdByName: string | null;
  voidedByName: string | null;
  createdAt: string;
  items: RawMaterialPurchaseItemRow[];
};

function startOfJakartaDay(key: string) {
  return new Date(`${key}T00:00:00+07:00`);
}

function endOfJakartaDay(key: string) {
  return new Date(`${key}T23:59:59.999+07:00`);
}

function dateClauses(filters: RawMaterialPurchaseFilters): SQL[] {
  const clauses: SQL[] = [];
  if (filters.fromKey) {
    clauses.push(gte(rawMaterialPurchases.purchaseDate, startOfJakartaDay(filters.fromKey)));
  }
  if (filters.toKey) {
    clauses.push(lte(rawMaterialPurchases.purchaseDate, endOfJakartaDay(filters.toKey)));
  }
  return clauses;
}

/**
 * Daftar nota belanja bahan beserta rincian item, pembuat/pembatal, dan KPI
 * total belanja aktif pada rentang & filter yang sama.
 */
export async function listRawMaterialPurchases(
  filters: RawMaterialPurchaseFilters = {},
) {
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 1), 100);
  const page = Math.max(filters.page ?? 1, 1);
  const offset = (page - 1) * pageSize;

  const baseClauses = dateClauses(filters);
  if (filters.businessUnitId === null) {
    baseClauses.push(isNull(rawMaterialPurchases.businessUnitId));
  } else if (filters.businessUnitId) {
    baseClauses.push(
      eq(rawMaterialPurchases.businessUnitId, filters.businessUnitId),
    );
  }
  const query = filters.q?.trim();
  if (query) {
    baseClauses.push(
      or(
        ilike(rawMaterialPurchases.supplierName, `%${query}%`),
        ilike(rawMaterialPurchases.note, `%${query}%`),
      )!,
    );
  }

  const clauses = [...baseClauses];
  if (filters.status) {
    clauses.push(eq(rawMaterialPurchases.status, filters.status));
  }

  const where = and(...clauses);
  const summaryWhere = and(
    ...baseClauses,
    eq(rawMaterialPurchases.status, "ACTIVE"),
  );

  const createdBy = alias(users, "purchase_created_by");
  const voidedBy = alias(users, "purchase_voided_by");

  const [rows, totalRows, summaryRows] = await Promise.all([
    db
      .select({
        id: rawMaterialPurchases.id,
        purchaseDate: rawMaterialPurchases.purchaseDate,
        supplierName: rawMaterialPurchases.supplierName,
        businessUnitId: rawMaterialPurchases.businessUnitId,
        businessUnitName: businessUnits.name,
        businessUnitCode: businessUnits.code,
        paymentMethod: rawMaterialPurchases.paymentMethod,
        totalAmount: rawMaterialPurchases.totalAmount,
        receiptPhotoKey: rawMaterialPurchases.receiptPhotoKey,
        financeEntryId: rawMaterialPurchases.financeEntryId,
        note: rawMaterialPurchases.note,
        status: rawMaterialPurchases.status,
        voidedAt: rawMaterialPurchases.voidedAt,
        voidReason: rawMaterialPurchases.voidReason,
        createdByName: createdBy.name,
        voidedByName: voidedBy.name,
        createdAt: rawMaterialPurchases.createdAt,
      })
      .from(rawMaterialPurchases)
      .leftJoin(
        businessUnits,
        eq(businessUnits.id, rawMaterialPurchases.businessUnitId),
      )
      .leftJoin(createdBy, eq(createdBy.id, rawMaterialPurchases.createdById))
      .leftJoin(voidedBy, eq(voidedBy.id, rawMaterialPurchases.voidedById))
      .where(where)
      .orderBy(
        desc(rawMaterialPurchases.purchaseDate),
        desc(rawMaterialPurchases.createdAt),
      )
      .limit(pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(rawMaterialPurchases)
      .where(where),
    db
      .select({
        activeTotalAmount:
          sql<number>`coalesce(sum(${rawMaterialPurchases.totalAmount}), 0)`.mapWith(
            Number,
          ),
        activeCount: sql<number>`count(*)`.mapWith(Number),
      })
      .from(rawMaterialPurchases)
      .where(summaryWhere),
  ]);

  const itemsByPurchase = new Map<string, RawMaterialPurchaseItemRow[]>();
  const purchaseIds = rows.map((row) => row.id);
  if (purchaseIds.length > 0) {
    const itemRows = await db
      .select({
        id: rawMaterialPurchaseItems.id,
        purchaseId: rawMaterialPurchaseItems.purchaseId,
        rawMaterialId: rawMaterialPurchaseItems.rawMaterialId,
        rawMaterialName: rawMaterials.name,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        purchaseQty: rawMaterialPurchaseItems.purchaseQty,
        usageQty: rawMaterialPurchaseItems.usageQty,
        totalCost: rawMaterialPurchaseItems.totalCost,
        unitCostCents: rawMaterialPurchaseItems.unitCostCents,
      })
      .from(rawMaterialPurchaseItems)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, rawMaterialPurchaseItems.rawMaterialId),
      )
      .where(inArray(rawMaterialPurchaseItems.purchaseId, purchaseIds))
      .orderBy(
        asc(rawMaterials.name),
        asc(rawMaterialPurchaseItems.id),
      );

    for (const item of itemRows) {
      const list = itemsByPurchase.get(item.purchaseId) ?? [];
      list.push({
        id: item.id,
        rawMaterialId: item.rawMaterialId,
        rawMaterialName: item.rawMaterialName,
        purchaseUnit: item.purchaseUnit,
        usageUnit: item.usageUnit,
        purchaseQty: item.purchaseQty,
        usageQty: item.usageQty,
        totalCost: item.totalCost,
        unitCostCents: item.unitCostCents,
      });
      itemsByPurchase.set(item.purchaseId, list);
    }
  }

  const total = totalRows[0]?.count ?? 0;
  const summary = summaryRows[0];

  return {
    rows: rows.map(
      (row): RawMaterialPurchaseRow => ({
        ...row,
        purchaseDate: row.purchaseDate.toISOString(),
        voidedAt: row.voidedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        items: itemsByPurchase.get(row.id) ?? [],
      }),
    ),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    activeTotalAmount: summary?.activeTotalAmount ?? 0,
    activeCount: summary?.activeCount ?? 0,
  };
}

/** Harga beli terakhir tiap barang dari nota aktif, sebagai acuan saat belanja. */
export async function listLastPurchases() {
  const rows = await db
    .selectDistinctOn([rawMaterialPurchaseItems.rawMaterialId], {
      rawMaterialId: rawMaterialPurchaseItems.rawMaterialId,
      totalCost: rawMaterialPurchaseItems.totalCost,
      usageQty: rawMaterialPurchaseItems.usageQty,
      purchaseDate: rawMaterialPurchases.purchaseDate,
      supplierName: rawMaterialPurchases.supplierName,
    })
    .from(rawMaterialPurchaseItems)
    .innerJoin(
      rawMaterialPurchases,
      eq(rawMaterialPurchases.id, rawMaterialPurchaseItems.purchaseId),
    )
    .where(eq(rawMaterialPurchases.status, "ACTIVE"))
    .orderBy(
      asc(rawMaterialPurchaseItems.rawMaterialId),
      desc(rawMaterialPurchases.purchaseDate),
      desc(rawMaterialPurchases.createdAt),
    );

  return rows.map((row) => ({
    ...row,
    purchaseDate: row.purchaseDate.toISOString(),
  }));
}

export type LastPurchase = Awaited<ReturnType<typeof listLastPurchases>>[number];

export type RawMaterialPurchaseList = Awaited<
  ReturnType<typeof listRawMaterialPurchases>
>;
