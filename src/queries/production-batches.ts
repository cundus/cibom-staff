import {
  and,
  asc,
  desc,
  eq,
  gte,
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
  productRecipeItems,
  productRecipes,
  productionBatchMaterials,
  productionBatches,
  products,
  rawMaterials,
  users,
} from "@/db/schema";
import { jakartaDateKey, jakartaRange } from "@/lib/format";
import { RETURN_BATCH_PREFIX, type StockSource } from "@/lib/inventory";

export type ProductionBatchStatus = "ACTIVE" | "VOID";

export type ProductionBatchFilters = {
  /** Tanggal produksi (YYYY-MM-DD, WIB). Kosong berarti tanpa batas. */
  fromKey?: string;
  toKey?: string;
  /** Bila diisi, tampilkan produk unit tersebut plus produk bersama. */
  businessUnitId?: string;
  productId?: string;
  status?: ProductionBatchStatus;
  /** Batasi ke hasil produksi dapur atau retur cabang. Kosong berarti keduanya. */
  source?: StockSource;
  /** Hanya batch yang stoknya masih tersisa di dapur. */
  onlyRemaining?: boolean;
  /**
   * `false` untuk staff tanpa `product_hpp:view`: seluruh nominal biaya/HPP
   * tidak dikirim ke klien.
   */
  includeCosts?: boolean;
  page?: number;
  pageSize?: number;
};

export type ProductionBatchMaterialRow = {
  id: string;
  rawMaterialId: string;
  rawMaterialName: string;
  usageUnit: string;
  qtyUsed: number;
  /** `null` bila user tidak boleh melihat biaya. */
  unitCostCents: number | null;
  totalCost: number | null;
};

export type ProductionBatchRow = {
  id: string;
  batchCode: string;
  productId: string;
  productName: string;
  businessUnitId: string | null;
  businessUnitName: string | null;
  businessUnitCode: string | null;
  productionDate: string;
  qtyProduced: number;
  qtyRejected: number;
  qtyRemaining: number;
  /** `null` bila user tidak boleh melihat biaya/HPP. */
  totalMaterialCost: number | null;
  unitHpp: number | null;
  note: string | null;
  status: ProductionBatchStatus;
  createdByName: string | null;
  voidedByName: string | null;
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  items: ProductionBatchMaterialRow[];
};

function startOfJakartaDay(key: string) {
  return new Date(`${key}T00:00:00+07:00`);
}

function endOfJakartaDay(key: string) {
  return new Date(`${key}T23:59:59.999+07:00`);
}

/** Produk yang tampil untuk sebuah unit: milik unit itu + produk bersama. */
function productUnitClause(businessUnitId: string) {
  return or(
    eq(products.businessUnitId, businessUnitId),
    isNull(products.businessUnitId),
  )!;
}

/** Retur cabang disimpan sebagai batch berkode `RET-`, selain itu produksi. */
const isReturnBatch = sql`starts_with(${productionBatches.batchCode}, ${RETURN_BATCH_PREFIX})`;

function sourceClause(source: StockSource): SQL {
  return source === "RETURN" ? isReturnBatch : sql`not ${isReturnBatch}`;
}

function dateClauses(filters: ProductionBatchFilters): SQL[] {
  const clauses: SQL[] = [];
  if (filters.fromKey) {
    clauses.push(
      gte(productionBatches.productionDate, startOfJakartaDay(filters.fromKey)),
    );
  }
  if (filters.toKey) {
    clauses.push(
      lte(productionBatches.productionDate, endOfJakartaDay(filters.toKey)),
    );
  }
  return clauses;
}

/**
 * Riwayat batch produksi beserta rincian bahan terpakai, pembuat/pembatal, dan
 * ringkasan qty ACTIVE pada filter yang sama.
 *
 * Nominal `totalMaterialCost`, `unitHpp`, dan biaya per bahan hanya diisi bila
 * `includeCosts` true — `STAFF_PRODUKSI` tanpa `product_hpp:view` menerima
 * `null` agar data keuangan dapur tidak bocor.
 */
export async function listProductionBatches(
  filters: ProductionBatchFilters = {},
) {
  const includeCosts = filters.includeCosts === true;
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 1), 100);
  const page = Math.max(filters.page ?? 1, 1);
  const offset = (page - 1) * pageSize;

  const baseClauses = dateClauses(filters);
  if (filters.businessUnitId) {
    baseClauses.push(productUnitClause(filters.businessUnitId));
  }
  if (filters.productId) {
    baseClauses.push(eq(productionBatches.productId, filters.productId));
  }

  if (filters.source) baseClauses.push(sourceClause(filters.source));
  if (filters.onlyRemaining) {
    baseClauses.push(sql`${productionBatches.qtyRemaining} > 0`);
  }

  const clauses = [...baseClauses];
  if (filters.status) {
    clauses.push(eq(productionBatches.status, filters.status));
  }
  const where = and(...clauses);
  const summaryWhere = and(
    ...baseClauses,
    eq(productionBatches.status, "ACTIVE"),
  );

  const createdBy = alias(users, "batch_created_by");
  const voidedBy = alias(users, "batch_voided_by");

  const [rows, totalRows, summaryRows] = await Promise.all([
    db
      .select({
        id: productionBatches.id,
        batchCode: productionBatches.batchCode,
        productId: productionBatches.productId,
        productName: products.name,
        businessUnitId: products.businessUnitId,
        businessUnitName: businessUnits.name,
        businessUnitCode: businessUnits.code,
        productionDate: productionBatches.productionDate,
        qtyProduced: productionBatches.qtyProduced,
        qtyRejected: productionBatches.qtyRejected,
        qtyRemaining: productionBatches.qtyRemaining,
        totalMaterialCost: productionBatches.totalMaterialCost,
        unitHpp: productionBatches.unitHpp,
        note: productionBatches.note,
        status: productionBatches.status,
        voidedAt: productionBatches.voidedAt,
        voidReason: productionBatches.voidReason,
        createdByName: createdBy.name,
        voidedByName: voidedBy.name,
        createdAt: productionBatches.createdAt,
      })
      .from(productionBatches)
      .innerJoin(products, eq(products.id, productionBatches.productId))
      .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
      .leftJoin(createdBy, eq(createdBy.id, productionBatches.createdById))
      .leftJoin(voidedBy, eq(voidedBy.id, productionBatches.voidedById))
      .where(where)
      .orderBy(
        desc(productionBatches.productionDate),
        desc(productionBatches.createdAt),
      )
      .limit(pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(productionBatches)
      .innerJoin(products, eq(products.id, productionBatches.productId))
      .where(where),
    db
      .select({
        producedQty:
          sql<number>`coalesce(sum(${productionBatches.qtyProduced}), 0)`.mapWith(
            Number,
          ),
        rejectedQty:
          sql<number>`coalesce(sum(${productionBatches.qtyRejected}), 0)`.mapWith(
            Number,
          ),
        activeBatchCount: sql<number>`count(*)`.mapWith(Number),
      })
      .from(productionBatches)
      .innerJoin(products, eq(products.id, productionBatches.productId))
      .where(summaryWhere),
  ]);

  const itemsByBatch = new Map<string, ProductionBatchMaterialRow[]>();
  const batchIds = rows.map((row) => row.id);
  if (batchIds.length > 0) {
    const itemRows = await db
      .select({
        id: productionBatchMaterials.id,
        batchId: productionBatchMaterials.batchId,
        rawMaterialId: productionBatchMaterials.rawMaterialId,
        rawMaterialName: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        qtyUsed: productionBatchMaterials.qtyUsed,
        unitCostCents: productionBatchMaterials.unitCostCents,
        totalCost: productionBatchMaterials.totalCost,
      })
      .from(productionBatchMaterials)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, productionBatchMaterials.rawMaterialId),
      )
      .where(inArray(productionBatchMaterials.batchId, batchIds))
      .orderBy(
        asc(rawMaterials.name),
        asc(productionBatchMaterials.id),
      );

    for (const item of itemRows) {
      const list = itemsByBatch.get(item.batchId) ?? [];
      list.push({
        id: item.id,
        rawMaterialId: item.rawMaterialId,
        rawMaterialName: item.rawMaterialName,
        usageUnit: item.usageUnit,
        qtyUsed: item.qtyUsed,
        unitCostCents: includeCosts ? item.unitCostCents : null,
        totalCost: includeCosts ? item.totalCost : null,
      });
      itemsByBatch.set(item.batchId, list);
    }
  }

  const total = totalRows[0]?.count ?? 0;
  const summary = summaryRows[0];

  return {
    rows: rows.map(
      (row): ProductionBatchRow => ({
        ...row,
        productionDate: row.productionDate.toISOString(),
        voidedAt: row.voidedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        totalMaterialCost: includeCosts ? row.totalMaterialCost : null,
        unitHpp: includeCosts ? row.unitHpp : null,
        items: itemsByBatch.get(row.id) ?? [],
      }),
    ),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      producedQty: summary?.producedQty ?? 0,
      rejectedQty: summary?.rejectedQty ?? 0,
      activeBatchCount: summary?.activeBatchCount ?? 0,
    },
  };
}

export type ProductionBatchList = Awaited<
  ReturnType<typeof listProductionBatches>
>;

/** KPI produksi dapur satu hari (batch ACTIVE saja, tanpa retur cabang). */
export async function getProductionDailySummary(dateKey = jakartaDateKey()) {
  const { from, to } = jakartaRange(dateKey, dateKey);
  const [row] = await db
    .select({
      producedQty:
        sql<number>`coalesce(sum(${productionBatches.qtyProduced}), 0)`.mapWith(
          Number,
        ),
      rejectedQty:
        sql<number>`coalesce(sum(${productionBatches.qtyRejected}), 0)`.mapWith(
          Number,
        ),
      batchCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.status, "ACTIVE"),
        sourceClause("PRODUCTION"),
        gte(productionBatches.productionDate, from),
        lte(productionBatches.productionDate, to),
      ),
    );

  return {
    producedQty: row?.producedQty ?? 0,
    rejectedQty: row?.rejectedQty ?? 0,
    batchCount: row?.batchCount ?? 0,
  };
}

export type KitchenStockRow = {
  productId: string;
  productName: string;
  businessUnitId: string | null;
  businessUnitName: string | null;
  businessUnitCode: string | null;
  totalQty: number;
  /** Bagian `totalQty` dari produksi dapur. */
  productionQty: number;
  /** Bagian `totalQty` dari retur cabang. */
  returnQty: number;
  oldestProductionDate: string;
  batchCount: number;
};

/**
 * Stok produk jadi yang siap dikirim ke cabang, dijumlah per produk dari batch
 * ACTIVE yang masih punya `qtyRemaining > 0`. `oldestProductionDate` adalah
 * batch tertua (kandidat FIFO berikutnya).
 */
export async function getKitchenStockSummary(filters: {
  businessUnitId?: string;
} = {}) {
  const clauses: SQL[] = [
    eq(productionBatches.status, "ACTIVE"),
    sql`${productionBatches.qtyRemaining} > 0`,
  ];
  if (filters.businessUnitId) {
    clauses.push(productUnitClause(filters.businessUnitId));
  }

  const rows = await db
    .select({
      productId: products.id,
      productName: products.name,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      totalQty:
        sql<number>`coalesce(sum(${productionBatches.qtyRemaining}), 0)`.mapWith(
          Number,
        ),
      productionQty:
        sql<number>`coalesce(sum(${productionBatches.qtyRemaining}) filter (where not ${isReturnBatch}), 0)`.mapWith(
          Number,
        ),
      returnQty:
        sql<number>`coalesce(sum(${productionBatches.qtyRemaining}) filter (where ${isReturnBatch}), 0)`.mapWith(
          Number,
        ),
      oldestProductionDate:
        sql<Date | string>`min(${productionBatches.productionDate})`,
      batchCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(productionBatches)
    .innerJoin(products, eq(products.id, productionBatches.productId))
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .where(and(...clauses))
    .groupBy(
      products.id,
      products.name,
      products.businessUnitId,
      businessUnits.name,
      businessUnits.code,
    )
    .orderBy(
      sql`coalesce(sum(${productionBatches.qtyRemaining}), 0) desc`,
      asc(products.name),
    );

  return rows.map(
    (row): KitchenStockRow => ({
      ...row,
      oldestProductionDate: new Date(row.oldestProductionDate).toISOString(),
    }),
  );
}

export type ProductionFormRecipeItem = {
  rawMaterialId: string;
  rawMaterialName: string;
  usageUnit: string;
  qtyRequired: number;
};

export type ProductionFormProduct = {
  id: string;
  name: string;
  businessUnitId: string | null;
  businessUnitName: string | null;
  recipe: {
    batchYield: number;
    items: ProductionFormRecipeItem[];
  } | null;
};

export type ProductionFormMaterial = {
  id: string;
  name: string;
  usageUnit: string;
  purchaseUnit: string;
  conversionFactor: number;
  stockQty: number;
  minStockQty: number;
};

/**
 * Opsi form produksi tanpa nominal biaya/HPP: produk aktif + resep (yield &
 * kebutuhan bahan) dan stok bahan terkini. Aman dipakai `STAFF_PRODUKSI`.
 */
export async function getProductionFormOptions() {
  const [productRows, materialRows] = await Promise.all([
    db
      .select({
        id: products.id,
        name: products.name,
        businessUnitId: products.businessUnitId,
        businessUnitName: businessUnits.name,
        recipeId: productRecipes.id,
        batchYield: productRecipes.batchYield,
      })
      .from(products)
      .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
      .leftJoin(productRecipes, eq(productRecipes.productId, products.id))
      .where(eq(products.isActive, true))
      .orderBy(asc(products.name)),
    db
      .select({
        id: rawMaterials.id,
        name: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        purchaseUnit: rawMaterials.purchaseUnit,
        conversionFactor: rawMaterials.conversionFactor,
        stockQty: rawMaterials.stockQty,
        minStockQty: rawMaterials.minStockQty,
      })
      .from(rawMaterials)
      .where(
        and(eq(rawMaterials.isActive, true), eq(rawMaterials.isComplete, true)),
      )
      .orderBy(asc(rawMaterials.name)),
  ]);

  const recipeIds = productRows
    .map((row) => row.recipeId)
    .filter((id): id is string => Boolean(id));

  const itemsByRecipe = new Map<string, ProductionFormRecipeItem[]>();
  if (recipeIds.length > 0) {
    const itemRows = await db
      .select({
        recipeId: productRecipeItems.recipeId,
        rawMaterialId: productRecipeItems.rawMaterialId,
        rawMaterialName: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        qtyRequired: productRecipeItems.qtyRequired,
      })
      .from(productRecipeItems)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, productRecipeItems.rawMaterialId),
      )
      .where(inArray(productRecipeItems.recipeId, recipeIds))
      .orderBy(asc(rawMaterials.name));

    for (const item of itemRows) {
      const list = itemsByRecipe.get(item.recipeId) ?? [];
      list.push({
        rawMaterialId: item.rawMaterialId,
        rawMaterialName: item.rawMaterialName,
        usageUnit: item.usageUnit,
        qtyRequired: item.qtyRequired,
      });
      itemsByRecipe.set(item.recipeId, list);
    }
  }

  return {
    products: productRows.map(
      (row): ProductionFormProduct => ({
        id: row.id,
        name: row.name,
        businessUnitId: row.businessUnitId,
        businessUnitName: row.businessUnitName,
        recipe: row.recipeId
          ? {
              batchYield: row.batchYield ?? 1,
              items: itemsByRecipe.get(row.recipeId) ?? [],
            }
          : null,
      }),
    ),
    materials: materialRows as ProductionFormMaterial[],
  };
}
