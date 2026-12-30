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
import { db } from "@/db";
import {
  branches,
  businessUnits,
  expenseCategories,
  outletRequestItems,
  outletRequests,
  rawMaterialMovements,
  rawMaterialPurchaseItems,
  rawMaterialPurchases,
  rawMaterials,
  restockMaterialItems,
  shiftExpenses,
  shifts,
  stockAllocations,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import { jakartaRange } from "@/lib/format";
import {
  computeConsumablesBenchmark,
  isConsumableExpenseCategoryName,
  type ConsumablesBenchmark,
  type RawMaterialMovementType,
  type StockLocation,
} from "@/lib/inventory";
import { getSupplyExpenses } from "./finance";
import { isChargedOutletRequest, outletItemCost } from "./outlet-requests";
import { branchUnitCondition } from "./shared";

export type RawMaterialMovementFilters = {
  /** Tanggal mutasi (`YYYY-MM-DD`, WIB). Kosong berarti tanpa batas. */
  fromKey?: string;
  toKey?: string;
  rawMaterialId?: string;
  /** `undefined` = semua unit, `null` = bahan bersama lintas usaha. */
  businessUnitId?: string | null;
  type?: RawMaterialMovementType;
  /** Kosong berarti gudang dan dapur. */
  location?: StockLocation;
  page?: number;
  pageSize?: number;
  /** Sertakan biaya per satuan pakai (sen rupiah) — butuh izin HPP. */
  includeCosts?: boolean;
};

export type RawMaterialMovementRow = {
  id: string;
  createdAt: string;
  rawMaterialId: string;
  rawMaterialName: string;
  usageUnit: string;
  purchaseUnit: string;
  conversionFactor: number;
  businessUnitName: string | null;
  type: RawMaterialMovementType;
  location: StockLocation;
  qtyDelta: number;
  balanceAfter: number;
  unitCostCents: number | null;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  createdByName: string | null;
};

export type RawMaterialMovementList = {
  rows: RawMaterialMovementRow[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  summary: {
    totalCount: number;
    /** Total kuantitas masuk (satuan pakai). */
    totalIn: number;
    /** Total kuantitas keluar dalam nilai positif (satuan pakai). */
    totalOut: number;
  };
};

/**
 * Kartu stok bahan baku (P07): riwayat `raw_material_movements` dengan filter
 * tanggal WIB, bahan, unit usaha, dan tipe mutasi. Ringkasan masuk/keluar
 * mengikuti filter yang sama (bukan hanya halaman yang tampil).
 */
export async function listRawMaterialMovements(
  filters: RawMaterialMovementFilters = {},
): Promise<RawMaterialMovementList> {
  const pageSize = Math.min(Math.max(filters.pageSize ?? 50, 1), 200);
  const page = Math.max(filters.page ?? 1, 1);
  const offset = (page - 1) * pageSize;

  const clauses: SQL[] = [];
  if (filters.fromKey || filters.toKey) {
    const { from, to } = jakartaRange(
      filters.fromKey ?? "1970-01-01",
      filters.toKey ?? "2999-12-31",
    );
    clauses.push(gte(rawMaterialMovements.createdAt, from));
    clauses.push(lte(rawMaterialMovements.createdAt, to));
  }
  if (filters.rawMaterialId) {
    clauses.push(eq(rawMaterialMovements.rawMaterialId, filters.rawMaterialId));
  }
  if (filters.businessUnitId === null) {
    clauses.push(isNull(rawMaterials.businessUnitId));
  } else if (filters.businessUnitId) {
    clauses.push(eq(rawMaterials.businessUnitId, filters.businessUnitId));
  }
  if (filters.type) {
    clauses.push(eq(rawMaterialMovements.type, filters.type));
  }
  if (filters.location) {
    clauses.push(eq(rawMaterialMovements.location, filters.location));
  }
  const where = clauses.length > 0 ? and(...clauses) : undefined;

  const [rows, summaryRows] = await Promise.all([
    db
      .select({
        id: rawMaterialMovements.id,
        createdAt: rawMaterialMovements.createdAt,
        rawMaterialId: rawMaterialMovements.rawMaterialId,
        rawMaterialName: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        purchaseUnit: rawMaterials.purchaseUnit,
        conversionFactor: rawMaterials.conversionFactor,
        businessUnitName: businessUnits.name,
        type: rawMaterialMovements.type,
        location: rawMaterialMovements.location,
        qtyDelta: rawMaterialMovements.qtyDelta,
        balanceAfter: rawMaterialMovements.balanceAfter,
        unitCostCents: rawMaterialMovements.unitCostCents,
        referenceType: rawMaterialMovements.referenceType,
        referenceId: rawMaterialMovements.referenceId,
        note: rawMaterialMovements.note,
        createdByName: users.name,
      })
      .from(rawMaterialMovements)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, rawMaterialMovements.rawMaterialId),
      )
      .leftJoin(businessUnits, eq(businessUnits.id, rawMaterials.businessUnitId))
      .leftJoin(users, eq(users.id, rawMaterialMovements.createdById))
      .where(where)
      .orderBy(
        desc(rawMaterialMovements.createdAt),
        desc(rawMaterialMovements.id),
      )
      .limit(pageSize)
      .offset(offset),
    db
      .select({
        totalCount: sql<number>`count(*)`.mapWith(Number),
        totalIn:
          sql<number>`coalesce(sum(${rawMaterialMovements.qtyDelta}) filter (where ${rawMaterialMovements.qtyDelta} > 0), 0)`.mapWith(
            Number,
          ),
        totalOut:
          sql<number>`coalesce(sum(-${rawMaterialMovements.qtyDelta}) filter (where ${rawMaterialMovements.qtyDelta} < 0), 0)`.mapWith(
            Number,
          ),
      })
      .from(rawMaterialMovements)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, rawMaterialMovements.rawMaterialId),
      )
      .where(where),
  ]);

  const summary = summaryRows[0];
  const total = summary?.totalCount ?? 0;

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      unitCostCents: filters.includeCosts ? row.unitCostCents : null,
    })),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    summary: {
      totalCount: summary?.totalCount ?? 0,
      totalIn: summary?.totalIn ?? 0,
      totalOut: summary?.totalOut ?? 0,
    },
  };
}

export type ConsumablesReportFilters = {
  fromKey: string;
  toKey: string;
  /** `undefined` = semua unit usaha. */
  businessUnitId?: string;
};

/** Semua kategori selain bahan produksi dihitung sebagai consumables. */
const CENTRAL_CONSUMABLE_CATEGORIES = [
  "CONSUMABLE",
  "PACKAGING",
  "SEASONING",
  "OIL",
] as const;

type CentralConsumableCategory = (typeof CENTRAL_CONSUMABLE_CATEGORIES)[number];

export type CentralConsumableItem = {
  rawMaterialId: string;
  rawMaterialName: string;
  category: CentralConsumableCategory;
  usageUnit: string;
  usageQty: number;
  /** Total belanja item pada periode (rupiah). */
  totalCost: number;
};

export type ConsumableExpenseCategory = {
  categoryId: string;
  categoryName: string;
  /** Total pengeluaran APPROVED kategori ini pada periode (rupiah). */
  amount: number;
};

export type ConsumablesReport = {
  /** Belanja pusat; hanya informasi karena menjadi biaya saat dikirim. */
  centralConsumablesCost: number;
  /** Barang pendukung yang dikirim ke dapur. */
  kitchenConsumablesCost: number;
  /** Pengeluaran shift ditambah kiriman gudang ke cabang. */
  branchConsumablesCost: number;
  totalConsumablesCost: number;
  totalItemsSold: number;
  /** Biaya consumables gabungan (dapur + cabang) per pcs (rupiah). */
  overallCostPerItem: number;
  /** Rata-rata tertimbang biaya consumables cabang per pcs (rupiah). */
  branchAvgCostPerItem: number;
  aboveBenchmarkCount: number;
  /** Benchmark per cabang, urut biaya per pcs tertinggi. */
  branchRows: ConsumablesBenchmark["rows"];
  /** Rincian belanja bahan CONSUMABLE & PACKAGING dari pusat. */
  centralItems: CentralConsumableItem[];
  /** Kategori pengeluaran shift yang terdeteksi otomatis & nominalnya. */
  categories: ConsumableExpenseCategory[];
};

/**
 * Laporan biaya consumables per pcs per cabang (P07).
 *
 * Sisi pusat: belanja bahan kategori `CONSUMABLE` + `PACKAGING` yang masih
 * `ACTIVE`. Sisi cabang: pengeluaran shift `APPROVED` yang nama kategorinya
 * cocok {@link isConsumableExpenseCategoryName} (minyak, bumbu, plastik, gas,
 * kemasan, dst.) ditambah barang pendukung yang dikirim gudang, dibagi pcs terjual (`transaction_items` transaksi
 * `COMPLETED`). Semua angka rupiah integer.
 *
 * Belanja/bahan bersama lintas unit (`business_unit_id` kosong) tetap dihitung
 * saat filter unit dipilih karena memang dipakai bersama (mis. gas & plastik).
 */
export async function getConsumablesReport(
  filters: ConsumablesReportFilters,
): Promise<ConsumablesReport> {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const unitId = filters.businessUnitId;

  const centralClauses: SQL[] = [
    eq(rawMaterialPurchases.status, "ACTIVE"),
    gte(rawMaterialPurchases.purchaseDate, from),
    lte(rawMaterialPurchases.purchaseDate, to),
    inArray(rawMaterials.category, [...CENTRAL_CONSUMABLE_CATEGORIES]),
  ];
  if (unitId) {
    // Sertakan nota bersama (tanpa unit) karena dipakai lintas usaha.
    centralClauses.push(
      or(
        eq(rawMaterialPurchases.businessUnitId, unitId),
        isNull(rawMaterialPurchases.businessUnitId),
      ) as SQL,
    );
  }

  const branchClauses: SQL[] = [eq(branches.isActive, true)];
  if (unitId) branchClauses.push(eq(branches.businessUnitId, unitId));

  const [centralItems, categoryList, branchList] = await Promise.all([
    db
      .select({
        rawMaterialId: rawMaterials.id,
        rawMaterialName: rawMaterials.name,
        category: rawMaterials.category,
        usageUnit: rawMaterials.usageUnit,
        usageQty:
          sql<number>`coalesce(sum(${rawMaterialPurchaseItems.usageQty}), 0)`.mapWith(
            Number,
          ),
        totalCost:
          sql<number>`coalesce(sum(${rawMaterialPurchaseItems.totalCost}), 0)`.mapWith(
            Number,
          ),
      })
      .from(rawMaterialPurchaseItems)
      .innerJoin(
        rawMaterialPurchases,
        eq(rawMaterialPurchases.id, rawMaterialPurchaseItems.purchaseId),
      )
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, rawMaterialPurchaseItems.rawMaterialId),
      )
      .where(and(...centralClauses))
      .groupBy(
        rawMaterials.id,
        rawMaterials.name,
        rawMaterials.category,
        rawMaterials.usageUnit,
      )
      .orderBy(
        desc(
          sql`coalesce(sum(${rawMaterialPurchaseItems.totalCost}), 0)`,
        ),
        asc(rawMaterials.name),
      ),
    db
      .select({
        id: expenseCategories.id,
        name: expenseCategories.name,
      })
      .from(expenseCategories),
    db
      .select({
        branchId: branches.id,
        branchName: branches.name,
        businessUnitName: businessUnits.name,
      })
      .from(branches)
      .leftJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(and(...branchClauses))
      .orderBy(asc(branches.name)),
  ]);

  const matchedCategories = categoryList.filter((category) =>
    isConsumableExpenseCategoryName(category.name),
  );
  const matchedCategoryIds = matchedCategories.map((category) => category.id);

  const salesWhere: SQL[] = [
    eq(transactions.status, "COMPLETED"),
    gte(transactions.createdAt, from),
    lte(transactions.createdAt, to),
  ];
  if (unitId) {
    salesWhere.push(branchUnitCondition(transactions.branchId, unitId));
  }

  const expenseWhere: SQL[] = [
    eq(shiftExpenses.status, "APPROVED"),
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
    inArray(shiftExpenses.categoryId, matchedCategoryIds),
  ];
  if (unitId) {
    expenseWhere.push(branchUnitCondition(shifts.branchId, unitId));
  }

  const deliveryWhere: SQL[] = [
    isChargedOutletRequest,
    gte(outletRequests.handledAt, from),
    lte(outletRequests.handledAt, to),
  ];
  if (unitId) {
    deliveryWhere.push(branchUnitCondition(outletRequests.branchId, unitId));
  }
  const restockDeliveryWhere: SQL[] = [
    eq(stockAllocations.type, "RESTOCK"),
    inArray(stockAllocations.status, [
      "PENDING",
      "RECEIVED",
      "DISCREPANCY",
      "RESOLVED",
    ]),
    gte(stockAllocations.createdAt, from),
    lte(stockAllocations.createdAt, to),
  ];
  if (unitId) {
    restockDeliveryWhere.push(
      branchUnitCondition(stockAllocations.branchId, unitId),
    );
  }

  const [
    salesRows,
    deliveryRows,
    restockDeliveryRows,
    supplies,
    expenseRows,
  ] = await Promise.all([
    db
      .select({
        branchId: transactions.branchId,
        itemsSold:
          sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
            Number,
          ),
      })
      .from(transactionItems)
      .innerJoin(
        transactions,
        eq(transactions.id, transactionItems.transactionId),
      )
      .where(and(...salesWhere))
      .groupBy(transactions.branchId),
    db
      .select({
        branchId: outletRequests.branchId,
        amount: sql<number>`coalesce(sum(${outletItemCost}), 0)`.mapWith(Number),
      })
      .from(outletRequestItems)
      .innerJoin(
        outletRequests,
        eq(outletRequests.id, outletRequestItems.requestId),
      )
      .where(and(...deliveryWhere))
      .groupBy(outletRequests.branchId),
    db
      .select({
        branchId: stockAllocations.branchId,
        amount:
          sql<number>`coalesce(sum(round(coalesce(${restockMaterialItems.finalQty}, ${restockMaterialItems.sentQty})::numeric * ${restockMaterialItems.unitCostCents} / 100)), 0)`.mapWith(
            Number,
          ),
      })
      .from(restockMaterialItems)
      .innerJoin(
        stockAllocations,
        eq(stockAllocations.id, restockMaterialItems.allocationId),
      )
      .where(and(...restockDeliveryWhere))
      .groupBy(stockAllocations.branchId),
    getSupplyExpenses({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      businessUnitId: unitId,
    }),
    matchedCategoryIds.length === 0
      ? Promise.resolve(
          [] as {
            branchId: string;
            categoryId: string | null;
            categoryName: string | null;
            amount: number;
          }[],
        )
      : db
          .select({
            branchId: shifts.branchId,
            categoryId: shiftExpenses.categoryId,
            categoryName: expenseCategories.name,
            amount:
              sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(
                Number,
              ),
          })
          .from(shiftExpenses)
          .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
          .innerJoin(
            expenseCategories,
            eq(expenseCategories.id, shiftExpenses.categoryId),
          )
          .where(and(...expenseWhere))
          .groupBy(
            shifts.branchId,
            shiftExpenses.categoryId,
            expenseCategories.name,
          ),
  ]);

  const itemsSoldByBranch = new Map(
    salesRows.map((row) => [row.branchId, row.itemsSold]),
  );

  const consumableByBranch = new Map<string, number>();
  for (const row of [...deliveryRows, ...restockDeliveryRows]) {
    if (!row.branchId) continue;
    consumableByBranch.set(
      row.branchId,
      (consumableByBranch.get(row.branchId) ?? 0) + row.amount,
    );
  }
  const byCategory = new Map<string, ConsumableExpenseCategory>();
  for (const row of expenseRows) {
    consumableByBranch.set(
      row.branchId,
      (consumableByBranch.get(row.branchId) ?? 0) + row.amount,
    );
    if (!row.categoryId) continue;
    const existing = byCategory.get(row.categoryId);
    if (existing) {
      existing.amount += row.amount;
    } else {
      byCategory.set(row.categoryId, {
        categoryId: row.categoryId,
        categoryName: row.categoryName ?? "Tanpa kategori",
        amount: row.amount,
      });
    }
  }

  const benchmark = computeConsumablesBenchmark(
    branchList.map((branch) => ({
      branchId: branch.branchId,
      branchName: branch.branchName,
      businessUnitName: branch.businessUnitName ?? "Umum",
      itemsSold: itemsSoldByBranch.get(branch.branchId) ?? 0,
      shiftConsumableCost: consumableByBranch.get(branch.branchId) ?? 0,
    })),
  );

  const centralConsumablesCost = centralItems.reduce(
    (total, item) => total + item.totalCost,
    0,
  );
  const branchConsumablesCost = benchmark.totalShiftConsumableCost;
  // Belanja pusat tidak dijumlahkan: barangnya dihitung saat dikirim.
  const totalConsumablesCost = supplies.kitchen + branchConsumablesCost;
  const totalItemsSold = benchmark.totalItemsSold;
  const overallCostPerItem =
    totalItemsSold > 0
      ? Math.round(totalConsumablesCost / totalItemsSold)
      : 0;

  return {
    centralConsumablesCost,
    kitchenConsumablesCost: supplies.kitchen,
    branchConsumablesCost,
    totalConsumablesCost,
    totalItemsSold,
    overallCostPerItem,
    branchAvgCostPerItem: benchmark.overallAvgCostPerItem,
    aboveBenchmarkCount: benchmark.aboveBenchmarkCount,
    branchRows: benchmark.rows,
    centralItems: centralItems.map((item) => ({
      ...item,
      category: item.category as CentralConsumableCategory,
    })),
    categories: [...byCategory.values()].sort((a, b) => b.amount - a.amount),
  };
}
