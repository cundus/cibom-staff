import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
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
import { jakartaDateKey, jakartaRange } from "@/lib/format";
import {
  compareSupplyUsage,
  isConsumableExpenseCategoryName,
  supplyUsagePhase,
  type RawMaterialMovementType,
} from "@/lib/inventory";
import { getSupplyExpensesByBranch } from "./finance";
import { isChargedOutletRequest } from "./outlet-requests";
import { branchUnitCondition, countedTransaction } from "./shared";

export type RawMaterialMovementFilters = {
  /** Tanggal mutasi (`YYYY-MM-DD`, WIB). Kosong berarti tanpa batas. */
  fromKey?: string;
  toKey?: string;
  rawMaterialId?: string;
  /** `undefined` = semua unit, `null` = bahan bersama lintas usaha. */
  businessUnitId?: string | null;
  type?: RawMaterialMovementType;
  /** Kosong berarti gudang dan dapur. */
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

/** Barang gudang atau belanja laci yang dipakai satu cabang. */
export type SupplyUsageItem = {
  name: string;
  /** Kosong untuk belanja dari laci. */
  qtyLabel: string | null;
  amount: number;
};

/** Tanggal WIB kiriman gudang pertama yang tercatat di tiap cabang. */
async function listFirstDeliveryDays() {
  const [requests, restocks] = await Promise.all([
    db
      .select({
        branchId: outletRequests.branchId,
        day: sql<string>`to_char(min(${outletRequests.handledAt}) at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`,
      })
      .from(outletRequests)
      .where(and(isChargedOutletRequest, isNotNull(outletRequests.handledAt)))
      .groupBy(outletRequests.branchId),
    db
      .select({
        branchId: stockAllocations.branchId,
        day: sql<string>`to_char(min(${stockAllocations.createdAt}) at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`,
      })
      .from(restockMaterialItems)
      .innerJoin(
        stockAllocations,
        eq(stockAllocations.id, restockMaterialItems.allocationId),
      )
      .where(
        and(
          eq(stockAllocations.type, "RESTOCK"),
          inArray(stockAllocations.status, [
            "PENDING",
            "RECEIVED",
            "DISCREPANCY",
            "RESOLVED",
          ]),
        ),
      )
      .groupBy(stockAllocations.branchId),
  ]);
  const first = new Map<string, string>();
  for (const { branchId, day } of [...requests, ...restocks]) {
    if (!branchId) continue;
    const known = first.get(branchId);
    if (!known || day < known) first.set(branchId, day);
  }
  return first;
}

/**
 * Pemakaian barang gerobak per porsi terjual, dibandingkan antar cabang dalam
 * unit usaha yang sama ({@link compareSupplyUsage}).
 *
 * Biaya = kiriman gudang + pengeluaran shift `APPROVED` yang kategorinya cocok
 * {@link isConsumableExpenseCategoryName}. Porsi dan belanja laci baru dihitung
 * sejak hari kiriman pertama cabang itu: sebelumnya barangnya tidak tercatat,
 * sehingga biaya per porsi akan tampak terlalu murah.
 */
export async function getConsumablesReport(filters: ConsumablesReportFilters) {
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

  const [centralItems, categoryList, branchList, firstDeliveryDays] = await Promise.all([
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
    listFirstDeliveryDays(),
  ]);

  const matchedCategoryIds = categoryList
    .filter((category) => isConsumableExpenseCategoryName(category.name))
    .map((category) => category.id);

  const salesWhere: SQL[] = [
    countedTransaction,
    gte(transactions.createdAt, from),
    lte(transactions.createdAt, to),
  ];
  const expenseWhere: SQL[] = [
    eq(shiftExpenses.status, "APPROVED"),
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
    inArray(shiftExpenses.categoryId, matchedCategoryIds),
  ];
  if (unitId) {
    salesWhere.push(branchUnitCondition(transactions.branchId, unitId));
    expenseWhere.push(branchUnitCondition(shifts.branchId, unitId));
  }

  const [salesRows, supplies, expenseRows] = await Promise.all([
    db
      .select({
        branchId: transactions.branchId,
        day: sql<string>`to_char(${transactions.createdAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`,
        itemsSold: sql<number>`sum(${transactionItems.quantity})`.mapWith(Number),
      })
      .from(transactionItems)
      .innerJoin(
        transactions,
        eq(transactions.id, transactionItems.transactionId),
      )
      .where(and(...salesWhere))
      .groupBy(transactions.branchId, sql`2`),
    getSupplyExpensesByBranch({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      businessUnitId: unitId,
    }),
    db
      .select({
        branchId: shifts.branchId,
        day: sql<string>`to_char(${shiftExpenses.createdAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`,
        categoryName: expenseCategories.name,
        amount: sql<number>`sum(${shiftExpenses.amount})`.mapWith(Number),
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(
        expenseCategories,
        eq(expenseCategories.id, shiftExpenses.categoryId),
      )
      .where(and(...expenseWhere))
      .groupBy(shifts.branchId, sql`2`, expenseCategories.name),
  ]);

  const rows = branchList.map((branch) => {
    const firstDay = firstDeliveryDays.get(branch.branchId);
    const isCounted = (row: { branchId: string | null; day: string }) =>
      row.branchId === branch.branchId &&
      firstDay !== undefined &&
      row.day >= firstDay;

    const cashByCategory = new Map<string, number>();
    for (const row of expenseRows.filter(isCounted)) {
      cashByCategory.set(
        row.categoryName,
        (cashByCategory.get(row.categoryName) ?? 0) + row.amount,
      );
    }
    const items: SupplyUsageItem[] = [
      ...(supplies.branches.get(branch.branchId) ?? []).map(
        ({ name, qtyLabel, amount }) => ({ name, qtyLabel, amount }),
      ),
      ...[...cashByCategory].map(([name, amount]) => ({
        name,
        qtyLabel: null,
        amount,
      })),
    ].sort((a, b) => b.amount - a.amount);

    return {
      branchId: branch.branchId,
      branchName: branch.branchName,
      businessUnitName: branch.businessUnitName ?? "Umum",
      hasDelivery: firstDay !== undefined,
      /** Terisi bila hitungannya mulai di tengah periode yang dipilih. */
      countedFrom: firstDay && firstDay > filters.fromKey ? firstDay : null,
      itemsSold: salesRows
        .filter(isCounted)
        .reduce((sum, row) => sum + row.itemsSold, 0),
      cost: items.reduce((sum, item) => sum + item.amount, 0),
      items,
    };
  });

  const phase = supplyUsagePhase(filters.fromKey, filters.toKey, jakartaDateKey());
  const branchConsumablesCost = rows.reduce((sum, row) => sum + row.cost, 0);
  return {
    phase,
    /** Belanja pusat; hanya informasi karena menjadi biaya saat dikirim. */
    centralConsumablesCost: centralItems.reduce(
      (sum, item) => sum + item.totalCost,
      0,
    ),
    /** Barang pendukung yang dipakai dapur; tidak dibagi ke cabang. */
    kitchenConsumablesCost: supplies.kitchen,
    /** Kiriman gudang ditambah belanja laci semua cabang aktif. */
    branchConsumablesCost,
    totalConsumablesCost: supplies.kitchen + branchConsumablesCost,
    totalItemsSold: rows.reduce((sum, row) => sum + row.itemsSold, 0),
    groups: compareSupplyUsage(rows, phase),
    /** Rincian belanja bahan pendukung & kemasan dari pusat. */
    centralItems: centralItems.map((item) => ({
      ...item,
      category: item.category as CentralConsumableCategory,
    })),
  };
}

export type ConsumablesReport = Awaited<ReturnType<typeof getConsumablesReport>>;
