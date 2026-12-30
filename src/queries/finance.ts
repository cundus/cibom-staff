import { and, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  expenseCategories,
  financeEntries,
  outletRequestItems,
  outletRequests,
  doughMaterials,
  productionBatchMaterials,
  productRecipeItems,
  products,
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
import { isChargedOutletRequest, outletItemCost } from "./outlet-requests";
import { soldProductKey, soldProductName } from "./sales";
import {
  branchUnitCondition,
  countedTransaction,
  nonCashPortion,
} from "./shared";

/** Filter dasar laporan keuangan (tanpa staff; data keuangan per cabang). */
export type FinanceFilters = {
  fromKey: string;
  toKey: string;
  branchId?: string;
  businessUnitId?: string;
};

export type FinanceEntryType = "INCOME" | "EXPENSE";
export type FinanceEntryStatus = "ACTIVE" | "VOID";
export type FinancePaymentMethod = "CASH" | "TRANSFER" | "QRIS";

export type ProfitLossMetricsInput = {
  omzet: number;
  totalHpp: number;
  shiftExpenses: number;
  generalExpenses: number;
  /** Barang pendukung yang keluar dari gudang ke gerobak atau dapur. */
  supplyExpenses?: number;
  otherIncome: number;
};

/**
 * Hitung metrik laba rugi kasar dari komponen mentah. Murni dan aman
 * terhadap omzet 0 (margin = 0, bukan NaN/Infinity) agar mudah diuji.
 */
export function computeProfitLossMetrics(input: ProfitLossMetricsInput) {
  const grossProfit = input.omzet - input.totalHpp;
  const totalExpenses =
    input.shiftExpenses + input.generalExpenses + (input.supplyExpenses ?? 0);
  const netProfit = grossProfit + input.otherIncome - totalExpenses;
  const grossMarginPct = input.omzet > 0 ? (grossProfit / input.omzet) * 100 : 0;
  const netMarginPct = input.omzet > 0 ? (netProfit / input.omzet) * 100 : 0;
  return {
    grossProfit,
    grossMarginPct,
    totalExpenses,
    netProfit,
    netMarginPct,
  };
}

function salesConditions(filters: FinanceFilters): SQL[] {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    countedTransaction,
    gte(transactions.createdAt, from),
    lte(transactions.createdAt, to),
  ];
  if (filters.branchId) {
    clauses.push(eq(transactions.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    clauses.push(
      branchUnitCondition(transactions.branchId, filters.businessUnitId),
    );
  }
  return clauses;
}

/**
 * Catatan buku kas milik satu unit usaha: kolom `business_unit_id` langsung,
 * atau cabangnya (kompatibilitas data lama yang belum punya unit usaha).
 */
function entryUnitCondition(businessUnitId: string): SQL {
  return sql`(
    ${financeEntries.businessUnitId} = ${businessUnitId}
    or (
      ${financeEntries.businessUnitId} is null
      and ${financeEntries.branchId} is not null
      and ${branchUnitCondition(financeEntries.branchId, businessUnitId)}
    )
  )`;
}

function entryConditions(filters: FinanceFilters): SQL[] {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(financeEntries.entryDate, from),
    lte(financeEntries.entryDate, to),
    eq(financeEntries.status, "ACTIVE"),
  ];
  if (filters.branchId) {
    clauses.push(eq(financeEntries.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    clauses.push(entryUnitCondition(filters.businessUnitId));
  }
  return clauses;
}

function shiftExpenseConditions(
  filters: FinanceFilters,
  status: "PENDING" | "APPROVED",
): SQL[] {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    eq(shiftExpenses.status, status),
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
  ];
  if (filters.branchId) {
    clauses.push(eq(shifts.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    clauses.push(
      branchUnitCondition(shifts.branchId, filters.businessUnitId),
    );
  }
  return clauses;
}

/**
 * Barang yang biayanya masuk HPP produk: kategori Bahan Produksi, atau barang
 * lain yang masuk adonan, pernah dipakai produksi, atau ada di resep lama. Kirimannya ke dapur tidak boleh dihitung sebagai
 * biaya karena sudah mengurangi laba saat produknya terjual.
 */
const costedInHpp = sql`(
  ${rawMaterials.category} = 'MAIN'
  or exists (
    select 1 from ${productRecipeItems}
    where ${productRecipeItems.rawMaterialId} = ${rawMaterials.id}
  )
  or exists (
    select 1 from ${doughMaterials}
    where ${doughMaterials.rawMaterialId} = ${rawMaterials.id}
  )
  or exists (
    select 1 from ${productionBatchMaterials}
    where ${productionBatchMaterials.rawMaterialId} = ${rawMaterials.id}
  )
)`;

/** Nama baris biaya barang pendukung yang keluar dari gudang. */
export const OUTLET_SUPPLY_LABEL = "Barang pendukung gerobak";
export const KITCHEN_SUPPLY_LABEL = "Barang pendukung dapur";

/**
 * Biaya barang pendukung, dihitung saat keluar dari gudang (bukan saat dibeli)
 * supaya tidak terhitung dua kali. Kiriman ke gerobak menjadi biaya cabangnya;
 * kiriman ke dapur tidak punya cabang, jadi hanya tampil di total.
 */
export async function getSupplyExpenses(
  filters: FinanceFilters,
): Promise<{ outlet: number; kitchen: number }> {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const outletClauses: SQL[] = [
    isChargedOutletRequest,
    gte(outletRequests.handledAt, from),
    lte(outletRequests.handledAt, to),
  ];
  if (filters.branchId) {
    outletClauses.push(eq(outletRequests.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    outletClauses.push(
      branchUnitCondition(outletRequests.branchId, filters.businessUnitId),
    );
  }
  const restockMaterialClauses: SQL[] = [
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
  if (filters.branchId) {
    restockMaterialClauses.push(
      eq(stockAllocations.branchId, filters.branchId),
    );
  }
  if (filters.businessUnitId) {
    restockMaterialClauses.push(
      branchUnitCondition(stockAllocations.branchId, filters.businessUnitId),
    );
  }
  const kitchenClauses: SQL[] = [
    eq(rawMaterialMovements.location, "KITCHEN"),
    inArray(rawMaterialMovements.type, ["TRANSFER", "TRANSFER_VOID"]),
    gte(rawMaterialMovements.createdAt, from),
    lte(rawMaterialMovements.createdAt, to),
    sql`not ${costedInHpp}`,
  ];
  if (filters.businessUnitId) {
    kitchenClauses.push(
      eq(rawMaterials.businessUnitId, filters.businessUnitId),
    );
  }

  const [outletRows, restockMaterialRows, kitchenRows] = await Promise.all([
    db
      .select({
        amount: sql<number>`coalesce(sum(${outletItemCost}), 0)`.mapWith(Number),
      })
      .from(outletRequestItems)
      .innerJoin(
        outletRequests,
        eq(outletRequests.id, outletRequestItems.requestId),
      )
      .where(and(...outletClauses)),
    db
      .select({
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
      .where(and(...restockMaterialClauses)),
    filters.branchId
      ? Promise.resolve([])
      : db
          .select({
            amount:
              sql<number>`coalesce(sum(round(${rawMaterialMovements.qtyDelta}::numeric * ${rawMaterialMovements.unitCostCents} / 100)), 0)`.mapWith(
                Number,
              ),
          })
          .from(rawMaterialMovements)
          .innerJoin(
            rawMaterials,
            eq(rawMaterials.id, rawMaterialMovements.rawMaterialId),
          )
          .where(and(...kitchenClauses)),
  ]);
  return {
    outlet:
      (outletRows[0]?.amount ?? 0) + (restockMaterialRows[0]?.amount ?? 0),
    kitchen: kitchenRows[0]?.amount ?? 0,
  };
}

export type ProfitLossProduct = {
  productKey: string;
  productId: string | null;
  productName: string;
  qtySold: number;
  omzet: number;
  totalHpp: number;
  grossProfit: number;
  marginPct: number;
  hasZeroHpp: boolean;
};

export type ProfitLossExpenseCategory = {
  categoryName: string;
  amount: number;
  source: "SHIFT" | "GENERAL" | "COMBINED";
};

/**
 * Ringkasan laba rugi kasar: omzet & HPP penjualan, pengeluaran shift yang
 * disetujui, serta pemasukan/pengeluaran umum (buku kas). Transaksi VOID tidak
 * dihitung karena memakai `countedTransaction`. Belanja barang dari nota bukan
 * biaya karena masih menjadi stok: bahan produksi dihitung lewat HPP, barang
 * pendukung saat dikirim. Arus kas tetap mencatatnya sebagai uang keluar.
 */
export async function getProfitLossSummary(filters: FinanceFilters) {
  const salesWhere = and(...salesConditions(filters));
  const itemWhere = and(...salesConditions(filters));
  const entryWhere = and(...entryConditions(filters));
  const approvedExpenseWhere = and(...shiftExpenseConditions(filters, "APPROVED"));

  const [
    salesAgg,
    itemAgg,
    entryAgg,
    purchaseAgg,
    supplies,
    expenseRows,
    generalCategoryRows,
    productRows,
  ] = await Promise.all([
      db
        .select({
          omzet:
            sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
        })
        .from(transactions)
        .where(salesWhere),
      db
        .select({
          totalHpp:
            sql<number>`coalesce(sum(${transactionItems.quantity} * ${transactionItems.unitHpp}), 0)`.mapWith(Number),
          zeroHppQty:
            sql<number>`coalesce(sum(${transactionItems.quantity}) filter (where ${transactionItems.unitHpp} = 0), 0)`.mapWith(Number),
          zeroHppProductCount:
            sql<number>`count(distinct case when ${transactionItems.unitHpp} = 0 then ${soldProductKey} end)`.mapWith(Number),
        })
        .from(transactionItems)
        .innerJoin(
          transactions,
          eq(transactions.id, transactionItems.transactionId),
        )
        .where(itemWhere),
      db
        .select({
          generalExpenses:
            sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'EXPENSE'), 0)`.mapWith(Number),
          otherIncome:
            sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'INCOME'), 0)`.mapWith(Number),
        })
        .from(financeEntries)
        .where(entryWhere),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${rawMaterialPurchaseItems.totalCost}), 0)`.mapWith(Number),
        })
        .from(rawMaterialPurchaseItems)
        .innerJoin(
          rawMaterialPurchases,
          eq(rawMaterialPurchases.id, rawMaterialPurchaseItems.purchaseId),
        )
        .innerJoin(
          financeEntries,
          eq(financeEntries.id, rawMaterialPurchases.financeEntryId),
        )
        .where(entryWhere),
      getSupplyExpenses(filters),
      db
        .select({
          categoryName:
            sql<string>`coalesce(${expenseCategories.name}, 'Tanpa kategori')`,
          amount:
            sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .leftJoin(
          expenseCategories,
          eq(expenseCategories.id, shiftExpenses.categoryId),
        )
        .where(approvedExpenseWhere)
        .groupBy(sql`coalesce(${expenseCategories.name}, 'Tanpa kategori')`),
      db
        .select({
          categoryName: financeEntries.category,
          amount:
            sql<number>`coalesce(sum(${financeEntries.amount}), 0)`.mapWith(Number),
        })
        .from(financeEntries)
        .where(
          and(
            entryWhere,
            eq(financeEntries.type, "EXPENSE"),
            // Nota belanja menjadi stok, bukan biaya.
            sql`not exists (
              select 1 from ${rawMaterialPurchases}
              where ${rawMaterialPurchases.financeEntryId} = ${financeEntries.id}
            )`,
          ),
        )
        .groupBy(financeEntries.category),
      db
        .select({
          productKey: soldProductKey,
          productId: sql<string | null>`max(${transactionItems.productId}::text)`,
          productName: soldProductName,
          qtySold:
            sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(Number),
          omzet:
            sql<number>`coalesce(sum(${transactionItems.subtotal}), 0)`.mapWith(Number),
          totalHpp:
            sql<number>`coalesce(sum(${transactionItems.quantity} * ${transactionItems.unitHpp}), 0)`.mapWith(Number),
          hasZeroHpp: sql<boolean>`bool_or(${transactionItems.unitHpp} = 0)`,
        })
        .from(transactionItems)
        .innerJoin(
          transactions,
          eq(transactions.id, transactionItems.transactionId),
        )
        .leftJoin(products, eq(products.id, transactionItems.productId))
        .where(itemWhere)
        .groupBy(soldProductKey)
        .orderBy(
          desc(sql`coalesce(sum(${transactionItems.subtotal}), 0)`),
        ),
    ]);

  const omzet = salesAgg[0]?.omzet ?? 0;
  const totalHpp = itemAgg[0]?.totalHpp ?? 0;
  const zeroHppQty = itemAgg[0]?.zeroHppQty ?? 0;
  const zeroHppProductCount = itemAgg[0]?.zeroHppProductCount ?? 0;
  const stockPurchases = purchaseAgg[0]?.amount ?? 0;
  const generalExpenses = (entryAgg[0]?.generalExpenses ?? 0) - stockPurchases;
  const supplyExpenses = supplies.outlet + supplies.kitchen;
  const otherIncome = entryAgg[0]?.otherIncome ?? 0;
  const shiftExpenseTotal = expenseRows.reduce((sum, row) => sum + row.amount, 0);

  const metrics = computeProfitLossMetrics({
    omzet,
    totalHpp,
    shiftExpenses: shiftExpenseTotal,
    generalExpenses,
    supplyExpenses,
    otherIncome,
  });

  const productSummaries: ProfitLossProduct[] = productRows.map((row) => {
    const grossProfit = row.omzet - row.totalHpp;
    return {
      ...row,
      grossProfit,
      marginPct: row.omzet > 0 ? (grossProfit / row.omzet) * 100 : 0,
    };
  });

  const categories = new Map<string, ProfitLossExpenseCategory>();
  const addCategory = (
    name: string,
    amount: number,
    source: "SHIFT" | "GENERAL",
  ) => {
    const label = name.trim() || "Tanpa kategori";
    const key = label.toLowerCase();
    const existing = categories.get(key);
    if (!existing) {
      categories.set(key, { categoryName: label, amount, source });
      return;
    }
    existing.amount += amount;
    if (existing.source !== source) existing.source = "COMBINED";
  };
  for (const row of expenseRows) addCategory(row.categoryName, row.amount, "SHIFT");
  for (const row of generalCategoryRows) {
    addCategory(row.categoryName, row.amount, "GENERAL");
  }
  if (supplies.outlet !== 0) {
    addCategory(OUTLET_SUPPLY_LABEL, supplies.outlet, "GENERAL");
  }
  if (supplies.kitchen !== 0) {
    addCategory(KITCHEN_SUPPLY_LABEL, supplies.kitchen, "GENERAL");
  }

  const expenseCategoriesList = [...categories.values()].sort(
    (a, b) => b.amount - a.amount,
  );

  return {
    fromKey: filters.fromKey,
    toKey: filters.toKey,
    branchId: filters.branchId,
    businessUnitId: filters.businessUnitId,
    omzet,
    totalHpp,
    zeroHppQty,
    zeroHppProductCount,
    shiftExpenses: shiftExpenseTotal,
    generalExpenses,
    /** Barang pendukung yang keluar dari gudang pada periode ini. */
    supplyExpenses,
    /** Belanja barang dari nota; menjadi stok, bukan biaya. */
    stockPurchases,
    otherIncome,
    ...metrics,
    products: productSummaries,
    expenseCategories: expenseCategoriesList,
  };
}

export type ProfitLossSummary = Awaited<
  ReturnType<typeof getProfitLossSummary>
>;

/**
 * Arus kas sederhana: hanya uang yang sudah terverifikasi/final dihitung
 * sebagai kas masuk, sementara dana PENDING ditampilkan terpisah sebagai
 * informasi agar admin tahu angka yang belum final.
 */
export async function getCashflowSummary(filters: FinanceFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const branchClause = [
    ...(filters.branchId ? [eq(shifts.branchId, filters.branchId)] : []),
    ...(filters.businessUnitId
      ? [branchUnitCondition(shifts.branchId, filters.businessUnitId)]
      : []),
  ];
  const transactionBranchClause = [
    ...(filters.branchId ? [eq(transactions.branchId, filters.branchId)] : []),
    ...(filters.businessUnitId
      ? [
          branchUnitCondition(
            transactions.branchId,
            filters.businessUnitId,
          ),
        ]
      : []),
  ];

  const [settlement, qrisVerified, income, shiftExpense, pendingSettlement, pendingQris, pendingExpense] =
    await Promise.all([
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${shifts.actualSettlement}), 0)`.mapWith(Number),
        })
        .from(shifts)
        .where(
          and(
            eq(shifts.settlementStatus, "VERIFIED"),
            sql`coalesce(${shifts.settledAt}, ${shifts.closedAt}) between ${from} and ${to}`,
            ...branchClause,
          ),
        ),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${nonCashPortion}), 0)`.mapWith(Number),
        })
        .from(transactions)
        .where(
          and(
            countedTransaction,
            eq(transactions.paymentMethod, "QRIS"),
            eq(transactions.qrisStatus, "VERIFIED"),
            gte(transactions.createdAt, from),
            lte(transactions.createdAt, to),
            ...transactionBranchClause,
          ),
        ),
      db
        .select({
          otherIncome:
            sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'INCOME'), 0)`.mapWith(Number),
          generalExpenses:
            sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'EXPENSE'), 0)`.mapWith(Number),
        })
        .from(financeEntries)
        .where(and(...entryConditions(filters))),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .where(and(...shiftExpenseConditions(filters, "APPROVED"))),
      db
        .select({
          count: sql<number>`count(*)`.mapWith(Number),
          amount:
            sql<number>`coalesce(sum(coalesce(${shifts.expectedCash}, ${shifts.closingCash}, 0)), 0)`.mapWith(Number),
        })
        .from(shifts)
        .where(
          and(
            eq(shifts.settlementStatus, "PENDING"),
            gte(shifts.closedAt, from),
            lte(shifts.closedAt, to),
            ...branchClause,
          ),
        ),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${nonCashPortion}), 0)`.mapWith(Number),
        })
        .from(transactions)
        .where(
          and(
            countedTransaction,
            eq(transactions.paymentMethod, "QRIS"),
            eq(transactions.qrisStatus, "PENDING"),
            gte(transactions.createdAt, from),
            lte(transactions.createdAt, to),
            ...transactionBranchClause,
          ),
        ),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .where(and(...shiftExpenseConditions(filters, "PENDING"))),
    ]);

  const verifiedCashSettlement = settlement[0]?.amount ?? 0;
  const verifiedQris = qrisVerified[0]?.amount ?? 0;
  const otherIncome = income[0]?.otherIncome ?? 0;
  const approvedShiftExpenses = shiftExpense[0]?.amount ?? 0;
  const generalExpenses = income[0]?.generalExpenses ?? 0;
  const totalInflow = verifiedCashSettlement + verifiedQris + otherIncome;
  // Setoran shift sudah bersih dari pengeluaran laci, jadi pengeluaran shift
  // hanya informasi. Menguranginya lagi membuat kas terpotong dua kali.
  const totalOutflow = generalExpenses;

  return {
    fromKey: filters.fromKey,
    toKey: filters.toKey,
    branchId: filters.branchId,
    businessUnitId: filters.businessUnitId,
    verifiedCashSettlement,
    verifiedQris,
    otherIncome,
    /** Sudah dipotong dari setoran; tidak termasuk `totalOutflow`. */
    approvedShiftExpenses,
    generalExpenses,
    totalInflow,
    totalOutflow,
    netCashflow: totalInflow - totalOutflow,
    pendingSettlementCount: pendingSettlement[0]?.count ?? 0,
    pendingSettlementAmount: pendingSettlement[0]?.amount ?? 0,
    pendingQrisAmount: pendingQris[0]?.amount ?? 0,
    pendingExpenseAmount: pendingExpense[0]?.amount ?? 0,
  };
}

export type CashflowSummary = Awaited<ReturnType<typeof getCashflowSummary>>;

export type FinanceEntryRow = {
  id: string;
  entryDate: string;
  type: FinanceEntryType;
  category: string;
  branchId: string | null;
  branchName: string | null;
  businessUnitId: string | null;
  businessUnitName: string | null;
  paymentMethod: FinancePaymentMethod;
  amount: number;
  description: string;
  note: string | null;
  status: FinanceEntryStatus;
  voidedAt: string | null;
  voidReason: string | null;
  createdByName: string | null;
  voidedByName: string | null;
  createdAt: string;
};

export type FinanceEntryListFilters = FinanceFilters & {
  type?: FinanceEntryType;
  status?: FinanceEntryStatus;
  page?: number;
  pageSize?: number;
  /** Batas atas ukuran halaman; ekspor CSV memakainya agar tidak terpotong. */
  maxPageSize?: number;
};

const createdBy = alias(users, "finance_created_by");
const voidedBy = alias(users, "finance_voided_by");
const branchBusinessUnit = alias(businessUnits, "finance_branch_business_unit");

/** Daftar paginated buku kas + total pemasukan/pengeluaran aktif. */
export async function listFinanceEntries(filters: FinanceEntryListFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const maxPageSize = Math.max(filters.maxPageSize ?? 100, 1);
  const pageSize = Math.min(Math.max(filters.pageSize ?? 20, 1), maxPageSize);
  const page = Math.max(filters.page ?? 1, 1);
  const offset = (page - 1) * pageSize;

  const clauses: SQL[] = [
    gte(financeEntries.entryDate, from),
    lte(financeEntries.entryDate, to),
  ];
  if (filters.branchId) {
    clauses.push(eq(financeEntries.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    clauses.push(entryUnitCondition(filters.businessUnitId));
  }
  if (filters.type) clauses.push(eq(financeEntries.type, filters.type));
  if (filters.status) clauses.push(eq(financeEntries.status, filters.status));

  const summaryClauses: SQL[] = [
    gte(financeEntries.entryDate, from),
    lte(financeEntries.entryDate, to),
    eq(financeEntries.status, "ACTIVE"),
  ];
  if (filters.branchId) {
    summaryClauses.push(eq(financeEntries.branchId, filters.branchId));
  }
  if (filters.businessUnitId) {
    summaryClauses.push(entryUnitCondition(filters.businessUnitId));
  }

  const where = and(...clauses);
  const [rows, totalRows, summaryRows] = await Promise.all([
    db
      .select({
        id: financeEntries.id,
        entryDate: financeEntries.entryDate,
        type: financeEntries.type,
        category: financeEntries.category,
        branchId: financeEntries.branchId,
        branchName: branches.name,
        businessUnitId: sql<string | null>`coalesce(${financeEntries.businessUnitId}::text, ${branches.businessUnitId}::text)`,
        businessUnitName: sql<string | null>`coalesce(${businessUnits.name}, ${branchBusinessUnit.name})`,
        paymentMethod: financeEntries.paymentMethod,
        amount: financeEntries.amount,
        description: financeEntries.description,
        note: financeEntries.note,
        status: financeEntries.status,
        voidedAt: financeEntries.voidedAt,
        voidReason: financeEntries.voidReason,
        createdByName: createdBy.name,
        voidedByName: voidedBy.name,
        createdAt: financeEntries.createdAt,
      })
      .from(financeEntries)
      .leftJoin(branches, eq(branches.id, financeEntries.branchId))
      .leftJoin(
        businessUnits,
        eq(businessUnits.id, financeEntries.businessUnitId),
      )
      .leftJoin(
        branchBusinessUnit,
        eq(branchBusinessUnit.id, branches.businessUnitId),
      )
      .leftJoin(createdBy, eq(createdBy.id, financeEntries.createdById))
      .leftJoin(voidedBy, eq(voidedBy.id, financeEntries.voidedById))
      .where(where)
      .orderBy(desc(financeEntries.entryDate), desc(financeEntries.createdAt))
      .limit(pageSize)
      .offset(offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(financeEntries)
      .where(where),
    db
      .select({
        incomeTotal:
          sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'INCOME'), 0)`.mapWith(Number),
        expenseTotal:
          sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'EXPENSE'), 0)`.mapWith(Number),
      })
      .from(financeEntries)
      .where(and(...summaryClauses)),
  ]);

  const total = totalRows[0]?.count ?? 0;

  return {
    rows: rows.map(
      (row): FinanceEntryRow => ({
        ...row,
        entryDate: row.entryDate.toISOString(),
        voidedAt: row.voidedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      }),
    ),
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
    incomeTotal: summaryRows[0]?.incomeTotal ?? 0,
    expenseTotal: summaryRows[0]?.expenseTotal ?? 0,
  };
}

export type FinanceEntryList = Awaited<ReturnType<typeof listFinanceEntries>>;

