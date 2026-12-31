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
  products,
  rawMaterialMovements,
  rawMaterialPurchaseItems,
  rawMaterialPurchases,
  rawMaterials,
  restockMaterialItems,
  shiftExpenses,
  shiftStock,
  shifts,
  stockAllocations,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import { jakartaRange } from "@/lib/format";
import { formatOutletQty, outletUnit } from "@/lib/inventory";
import { isChargedOutletRequest, outletItemCost } from "./outlet-requests";
import { loadKitchenCosts, loadMaterialCosts } from "./product-modal";
import { soldProductKey, soldProductName } from "./sales";
import {
  approvedExpense,
  branchUnitCondition,
  cashPortion,
  countedTransaction,
  disputedQris,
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
  /** Uang laci kurang, barang rusak, barang hilang, dan biaya QRIS. */
  losses?: number;
  otherIncome: number;
};

/**
 * Hitung metrik laba rugi kasar dari komponen mentah. Murni dan aman
 * terhadap omzet 0 (margin = 0, bukan NaN/Infinity) agar mudah diuji.
 */
export function computeProfitLossMetrics(input: ProfitLossMetricsInput) {
  const grossProfit = input.omzet - input.totalHpp;
  const totalExpenses =
    input.shiftExpenses +
    input.generalExpenses +
    (input.supplyExpenses ?? 0) +
    (input.losses ?? 0);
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

function total<T>(rows: T[], pick: (row: T) => number) {
  return rows.reduce((sum, row) => sum + pick(row), 0);
}

/** Uang diterima dikurangi kewajiban setor satu shift; minus berarti kurang. */
const settlementGap = sql`(${shifts.actualSettlement} - (
  ${shifts.openingCash}
  + (select coalesce(sum(${cashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})
  + (select coalesce(sum(${nonCashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${disputedQris})
  - (select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id} and ${approvedExpense})
))`;

/** Pcs yang kurang dari catatan saat tutup shift; minus berarti lebih. */
const missingStock = sql`(${shiftStock.openingStock} + ${shiftStock.restockedQty} - ${shiftStock.soldQty} - ${shiftStock.physicalStock} - ${shiftStock.wasteQty})`;

/**
 * Kerugian yang tidak pernah ditulis sebagai pengeluaran, menurut tanggal buka
 * shift. Uang laci dibandingkan dengan rumus kewajiban setor yang sama dengan
 * verifikasi setoran, dan baru dihitung setelah diverifikasi. Uang lebih tidak
 * dianggap laba karena biasanya salah ketik atau penjualan yang belum dicatat.
 * Barang hilang memakai selisih bersih: lebih di satu menu menutup kurang di
 * menu lain, karena biasanya salah pilih menu di kasir.
 */
async function getShiftLossesByBranch(filters: FinanceFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const shiftClauses: SQL[] = [
    gte(shifts.openedAt, from),
    lte(shifts.openedAt, to),
    ...(filters.branchId ? [eq(shifts.branchId, filters.branchId)] : []),
    ...(filters.businessUnitId
      ? [branchUnitCondition(shifts.branchId, filters.businessUnitId)]
      : []),
  ];
  const gap = settlementGap;
  const verified = sql`${shifts.settlementStatus} = 'VERIFIED'`;

  const [cashRows, stockCounts, materialCost] = await Promise.all([
    db
      .select({
        branchId: shifts.branchId,
        shortage: sql<number>`coalesce(sum(greatest(-${gap}, 0)) filter (where ${verified}), 0)`.mapWith(Number),
        shortageCount: sql<number>`count(*) filter (where ${verified} and ${gap} < 0)`.mapWith(Number),
        overage: sql<number>`coalesce(sum(greatest(${gap}, 0)) filter (where ${verified}), 0)`.mapWith(Number),
        overageCount: sql<number>`count(*) filter (where ${verified} and ${gap} > 0)`.mapWith(Number),
        unverifiedCount: sql<number>`count(*) filter (where ${shifts.status} = 'OPEN' or ${shifts.settlementStatus} = 'PENDING')`.mapWith(Number),
      })
      .from(shifts)
      .where(and(...shiftClauses))
      .groupBy(shifts.branchId),
    db
      .select({
        branchId: shifts.branchId,
        day: sql<string>`to_char(${shifts.openedAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`,
        name: shiftStock.productName,
        productId: shiftStock.productId,
        storedHpp: shiftStock.unitHpp,
        wasteQty: sql<number>`sum(${shiftStock.wasteQty})`.mapWith(Number),
        missingQty: sql<number>`sum(${missingStock})`.mapWith(Number),
      })
      .from(shiftStock)
      .innerJoin(shifts, eq(shifts.id, shiftStock.shiftId))
      .where(
        and(
          eq(shifts.status, "CLOSED"),
          sql`${shiftStock.physicalStock} is not null`,
          ...shiftClauses,
        ),
      )
      .groupBy(
        shifts.branchId,
        sql`2`,
        shiftStock.productName,
        shiftStock.productId,
        shiftStock.unitHpp,
      ),
    loadMaterialCosts(),
  ]);
  // Hanya modal bahan: biaya dapur sudah habis dibagi ke porsi yang terjual.
  const stockRows = stockCounts.map((row) => {
    const { cost } = materialCost(row.productId, row.day, row.storedHpp);
    return {
      ...row,
      wasteCost: row.wasteQty * cost,
      missingCost: row.missingQty * cost,
    };
  });
  return { cashRows, stockRows };
}

/**
 * Barang terjual beserta modal lengkapnya: bahan + biaya dapur per porsi.
 * Dihitung saat laporan dibuka; catatan penjualannya tidak diubah.
 */
async function getSoldModal(filters: FinanceFilters) {
  const day = sql<string>`to_char(${transactions.createdAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  const [materialCost, rows] = await Promise.all([
    loadMaterialCosts(),
    db
      .select({
        day,
        branchId: transactions.branchId,
        productKey: soldProductKey,
        productId: transactionItems.productId,
        storedHpp: transactionItems.unitHpp,
        qty: sql<number>`sum(${transactionItems.quantity})`.mapWith(Number),
        lastAt: sql<number>`extract(epoch from max(${transactions.createdAt}))`.mapWith(Number),
      })
      .from(transactionItems)
      .innerJoin(transactions, eq(transactions.id, transactionItems.transactionId))
      .where(and(...salesConditions(filters)))
      .groupBy(
        sql`1`,
        transactions.branchId,
        soldProductKey,
        transactionItems.productId,
        transactionItems.unitHpp,
      ),
  ]);
  const kitchenCost = await loadKitchenCosts([...new Set(rows.map((row) => row.day))]);
  return rows.map((row) => {
    const material = materialCost(row.productId, row.day, row.storedHpp);
    const unitHpp = material.cost + kitchenCost(row.day);
    return {
      ...row,
      confirmed: material.confirmed,
      /** Modal bahannya belum pernah diisi. */
      zero: material.cost === 0,
      unitHpp,
      amount: row.qty * unitHpp,
    };
  });
}

/** Satu baris per menu dan modal, yang terakhir terjual di atas. */
function groupSoldModal(rows: Awaited<ReturnType<typeof getSoldModal>>) {
  const groups = new Map<
    string,
    { unitHpp: number; confirmed: boolean; qty: number; amount: number; lastAt: number }
  >();
  for (const row of rows) {
    const key = `${row.unitHpp}|${row.confirmed}`;
    const group = groups.get(key);
    if (!group) {
      groups.set(key, {
        unitHpp: row.unitHpp,
        confirmed: row.confirmed,
        qty: row.qty,
        amount: row.amount,
        lastAt: row.lastAt,
      });
      continue;
    }
    group.qty += row.qty;
    group.amount += row.amount;
    group.lastAt = Math.max(group.lastAt, row.lastAt);
  }
  return [...groups.values()].sort((a, b) => b.lastAt - a.lastAt);
}

async function getShiftLosses(filters: FinanceFilters) {
  const { cashRows, stockRows } = await getShiftLossesByBranch(filters);
  return {
    cash: {
      shortage: total(cashRows, (row) => row.shortage),
      shortageCount: total(cashRows, (row) => row.shortageCount),
      overage: total(cashRows, (row) => row.overage),
      overageCount: total(cashRows, (row) => row.overageCount),
      unverifiedCount: total(cashRows, (row) => row.unverifiedCount),
    },
    stock: {
      wasteCost: total(stockRows, (row) => row.wasteCost),
      wasteQty: total(stockRows, (row) => row.wasteQty),
      missingCost: total(stockRows, (row) => row.missingCost),
      missingQty: total(stockRows, (row) => row.missingQty),
    },
  };
}

const supplyMaterial = {
  name: sql<string>`coalesce(${rawMaterials.name}, 'Lainnya')`,
  category: sql<string>`coalesce(${rawMaterials.category}::text, '')`,
  purchaseUnit: sql<string>`coalesce(${rawMaterials.purchaseUnit}, 'pcs')`,
  usageUnit: sql<string>`coalesce(${rawMaterials.usageUnit}, 'pcs')`,
  conversionFactor: sql<number>`coalesce(${rawMaterials.conversionFactor}, 1)`.mapWith(Number),
};

type SupplyRow = {
  branchId: string | null;
  name: string;
  category: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  unitCostCents: number | null;
  /** Jumlah dalam satuan hitung (gram, lembar, pcs). */
  qty: number;
  amount: number;
  lastAt: number;
};

/** Nama baris biaya barang pendukung yang keluar dari gudang. */
export const OUTLET_SUPPLY_LABEL = "Barang pendukung gerobak";
export const KITCHEN_SUPPLY_LABEL = "Barang pendukung dapur";

/**
 * Biaya barang pendukung, dihitung saat keluar dari gudang (bukan saat dibeli)
 * supaya tidak terhitung dua kali. Kiriman ke gerobak menjadi biaya cabangnya;
 * pemakaian dapur tidak punya cabang, jadi hanya tampil di total. Bahan
 * adonan tidak ikut karena biayanya sudah lewat HPP (ditolak saat dicatat).
 */
async function getSupplyItems(
  filters: FinanceFilters,
): Promise<SupplyRow[]> {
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
    inArray(rawMaterialMovements.type, ["TRANSFER", "TRANSFER_VOID"]),
    gte(rawMaterialMovements.createdAt, from),
    lte(rawMaterialMovements.createdAt, to),
  ];
  if (filters.businessUnitId) {
    kitchenClauses.push(
      eq(rawMaterials.businessUnitId, filters.businessUnitId),
    );
  }

  const [outletRows, restockMaterialRows, kitchenRows] = await Promise.all([
    db
      .select({
        branchId: outletRequests.branchId,
        ...supplyMaterial,
        unitCostCents: outletRequestItems.unitCostCents,
        qty: sql<number>`coalesce(sum(coalesce(${outletRequestItems.finalQty}, ${outletRequestItems.sentQty}, 0)), 0)`.mapWith(Number),
        lastAt: sql<number>`extract(epoch from max(${outletRequests.handledAt}))`.mapWith(Number),
        amount: sql<number>`coalesce(sum(${outletItemCost}), 0)`.mapWith(Number),
      })
      .from(outletRequestItems)
      .innerJoin(
        outletRequests,
        eq(outletRequests.id, outletRequestItems.requestId),
      )
      .leftJoin(
        rawMaterials,
        eq(rawMaterials.id, outletRequestItems.rawMaterialId),
      )
      .where(and(...outletClauses))
      .groupBy(
        outletRequests.branchId,
        rawMaterials.id,
        outletRequestItems.unitCostCents,
      ),
    db
      .select({
        branchId: stockAllocations.branchId,
        ...supplyMaterial,
        unitCostCents: restockMaterialItems.unitCostCents,
        qty: sql<number>`coalesce(sum(coalesce(${restockMaterialItems.finalQty}, ${restockMaterialItems.sentQty})), 0)`.mapWith(Number),
        lastAt: sql<number>`extract(epoch from max(${stockAllocations.createdAt}))`.mapWith(Number),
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
      .leftJoin(
        rawMaterials,
        eq(rawMaterials.id, restockMaterialItems.rawMaterialId),
      )
      .where(and(...restockMaterialClauses))
      .groupBy(
        stockAllocations.branchId,
        rawMaterials.id,
        restockMaterialItems.unitCostCents,
      ),
    filters.branchId
      ? Promise.resolve([])
      : db
          .select({
            ...supplyMaterial,
            unitCostCents: rawMaterialMovements.unitCostCents,
            qty: sql<number>`coalesce(sum(-${rawMaterialMovements.qtyDelta}), 0)`.mapWith(Number),
            lastAt: sql<number>`extract(epoch from max(${rawMaterialMovements.createdAt}))`.mapWith(Number),
            amount:
              sql<number>`coalesce(sum(round(-${rawMaterialMovements.qtyDelta}::numeric * ${rawMaterialMovements.unitCostCents} / 100)), 0)`.mapWith(
                Number,
              ),
          })
          .from(rawMaterialMovements)
          .innerJoin(
            rawMaterials,
            eq(rawMaterials.id, rawMaterialMovements.rawMaterialId),
          )
          .where(and(...kitchenClauses))
          .groupBy(rawMaterials.id, rawMaterialMovements.unitCostCents),
  ]);
  return [
    ...outletRows,
    ...restockMaterialRows,
    ...kitchenRows.map((row) => ({ ...row, branchId: null })),
  ];
}

/**
 * Satu baris per barang dan harga satuan. Barang yang harganya berubah muncul
 * berurutan, harga terbaru di atas; barang dengan total terbesar lebih dulu.
 */
function summarizeSupplies(rows: SupplyRow[]) {
  const lines = new Map<
    string,
    {
      name: string;
      unit: string;
      unitPrice: number;
      amount: number;
      qty: number;
      lastAt: number;
      material: SupplyRow;
    }
  >();
  const totals = new Map<string, number>();
  for (const row of rows) {
    const { label, factor } = outletUnit(row);
    const unit = label.replace("× ", "");
    const unitPrice = Math.round(((row.unitCostCents ?? 0) * factor) / 100);
    const key = `${row.name}|${unit}|${unitPrice}`;
    const line = lines.get(key) ?? {
      name: row.name,
      unit,
      unitPrice,
      amount: 0,
      qty: 0,
      lastAt: 0,
      material: row,
    };
    line.qty += row.qty;
    line.amount += row.amount;
    line.lastAt = Math.max(line.lastAt, row.lastAt);
    lines.set(key, line);
    totals.set(row.name, (totals.get(row.name) ?? 0) + row.amount);
  }
  return [...lines.values()]
    .filter((line) => line.amount !== 0)
    .sort(
      (a, b) =>
        (totals.get(b.name) ?? 0) - (totals.get(a.name) ?? 0) ||
        a.name.localeCompare(b.name, "id") ||
        b.lastAt - a.lastAt,
    )
    .map(({ material, qty, name, unit, unitPrice, amount }) => ({
      name,
      unit,
      unitPrice,
      amount,
      qtyLabel: formatOutletQty(qty, material),
    }));
}

export type ProfitLossSupply = ReturnType<typeof summarizeSupplies>[number];

export async function getSupplyExpenses(filters: FinanceFilters) {
  const items = await getSupplyItems(filters);
  const outletItems = summarizeSupplies(items.filter((item) => item.branchId !== null));
  const kitchenItems = summarizeSupplies(items.filter((item) => item.branchId === null));
  return {
    outlet: total(outletItems, (item) => item.amount),
    kitchen: total(kitchenItems, (item) => item.amount),
    outletItems,
    kitchenItems,
  };
}

/** Barang pendukung per cabang beserta rinciannya, plus total dapur. */
export async function getSupplyExpensesByBranch(filters: FinanceFilters) {
  const items = await getSupplyItems(filters);
  const byBranch = new Map<string, SupplyRow[]>();
  for (const item of items) {
    if (item.branchId === null) continue;
    const own = byBranch.get(item.branchId) ?? [];
    own.push(item);
    byBranch.set(item.branchId, own);
  }
  return {
    kitchen: total(
      items.filter((item) => item.branchId === null),
      (item) => item.amount,
    ),
    branches: new Map(
      [...byBranch].map(([branchId, rows]) => [branchId, summarizeSupplies(rows)]),
    ),
  };
}

/** Nota belanja menjadi stok, bukan biaya. */
const notStockPurchase = sql`not exists (
  select 1 from ${rawMaterialPurchases}
  where ${rawMaterialPurchases.financeEntryId} = ${financeEntries.id}
)`;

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
  const entryWhere = and(...entryConditions(filters));
  const approvedExpenseWhere = and(...shiftExpenseConditions(filters, "APPROVED"));

  const [
    salesAgg,
    entryAgg,
    purchaseAgg,
    supplies,
    expenseRows,
    generalCategoryRows,
    productRows,
    losses,
    pendingExpenseAgg,
    soldRows,
  ] = await Promise.all([
      db
        .select({
          omzet:
            sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
          paymentFees:
            sql<number>`coalesce(sum(${transactions.paymentFeeAmount}), 0)`.mapWith(Number),
        })
        .from(transactions)
        .where(salesWhere),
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
            notStockPurchase,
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
        })
        .from(transactionItems)
        .innerJoin(
          transactions,
          eq(transactions.id, transactionItems.transactionId),
        )
        .leftJoin(products, eq(products.id, transactionItems.productId))
        .where(salesWhere)
        .groupBy(soldProductKey)
        .orderBy(
          desc(sql`coalesce(sum(${transactionItems.subtotal}), 0)`),
        ),
      getShiftLosses(filters),
      db
        .select({
          amount:
            sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .where(and(...shiftExpenseConditions(filters, "PENDING"))),
      getSoldModal(filters),
    ]);

  const omzet = salesAgg[0]?.omzet ?? 0;
  const totalHpp = total(soldRows, (row) => row.amount);
  const zeroRows = soldRows.filter((row) => row.zero);
  const zeroHppQty = total(zeroRows, (row) => row.qty);
  const zeroHppProductCount = new Set(zeroRows.map((row) => row.productKey)).size;
  const stockPurchases = purchaseAgg[0]?.amount ?? 0;
  const generalExpenses = (entryAgg[0]?.generalExpenses ?? 0) - stockPurchases;
  const supplyExpenses = supplies.outlet + supplies.kitchen;
  const otherIncome = entryAgg[0]?.otherIncome ?? 0;
  const shiftExpenseTotal = expenseRows.reduce((sum, row) => sum + row.amount, 0);

  const paymentFees = salesAgg[0]?.paymentFees ?? 0;

  const metrics = computeProfitLossMetrics({
    omzet,
    totalHpp,
    shiftExpenses: shiftExpenseTotal,
    generalExpenses,
    supplyExpenses,
    losses:
      losses.cash.shortage +
      losses.stock.wasteCost +
      losses.stock.missingCost +
      paymentFees,
    otherIncome,
  });

  const productSummaries: ProfitLossProduct[] = productRows.map((row) => {
    const sold = soldRows.filter((item) => item.productKey === row.productKey);
    const productHpp = total(sold, (item) => item.amount);
    const grossProfit = row.omzet - productHpp;
    return {
      ...row,
      totalHpp: productHpp,
      hasZeroHpp: sold.some((item) => item.zero),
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
    outletSupplyItems: supplies.outletItems,
    kitchenSupplyItems: supplies.kitchenItems,
    /** Belanja barang dari nota; menjadi stok, bukan biaya. */
    stockPurchases,
    otherIncome,
    cashShortage: losses.cash.shortage,
    cashShortageCount: losses.cash.shortageCount,
    /** Uang lebih dari kewajiban setor; informasi saja, tidak masuk laba. */
    cashOverage: losses.cash.overage,
    cashOverageCount: losses.cash.overageCount,
    wasteCost: losses.stock.wasteCost,
    wasteQty: losses.stock.wasteQty,
    /** Bisa minus bila barang yang lebih melebihi yang kurang. */
    missingStockCost: losses.stock.missingCost,
    missingStockQty: losses.stock.missingQty,
    paymentFees,
    /** Penyebab angka masih bisa berubah. */
    unverifiedShiftCount: losses.cash.unverifiedCount,
    pendingExpenses: pendingExpenseAgg[0]?.amount ?? 0,
    ...metrics,
    products: productSummaries,
    /** Modal per menu; satu menu bisa beberapa baris bila modalnya berubah. */
    hppItems: productSummaries.flatMap((product) =>
      groupSoldModal(
        soldRows.filter((row) => row.productKey === product.productKey),
      ).map(({ unitHpp, confirmed, qty, amount }) => ({
        productName: product.productName,
        unitHpp,
        confirmed,
        qty,
        amount,
      })),
    ),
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

/**
 * Laba rugi tiap cabang dengan rumus yang sama seperti
 * {@link getProfitLossSummary}. Baris `branchId` kosong adalah biaya pusat yang
 * tidak milik cabang mana pun, supaya jumlah semua baris sama dengan total.
 */
export async function getProfitLossByBranch(filters: FinanceFilters) {
  const [sales, hpp, expenses, entries, supplies, losses, names] =
    await Promise.all([
      db
        .select({
          branchId: transactions.branchId,
          omzet: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
          paymentFees: sql<number>`coalesce(sum(${transactions.paymentFeeAmount}), 0)`.mapWith(Number),
          transactionCount: sql<number>`count(*)`.mapWith(Number),
        })
        .from(transactions)
        .where(and(...salesConditions(filters)))
        .groupBy(transactions.branchId),
      getSoldModal(filters),
      db
        .select({
          branchId: shifts.branchId,
          amount: sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
        .where(and(...shiftExpenseConditions(filters, "APPROVED")))
        .groupBy(shifts.branchId),
      db
        .select({
          branchId: financeEntries.branchId,
          expense: sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'EXPENSE' and ${notStockPurchase}), 0)`.mapWith(Number),
          income: sql<number>`coalesce(sum(${financeEntries.amount}) filter (where ${financeEntries.type} = 'INCOME'), 0)`.mapWith(Number),
        })
        .from(financeEntries)
        .where(and(...entryConditions(filters)))
        .groupBy(financeEntries.branchId),
      getSupplyItems(filters),
      getShiftLossesByBranch(filters),
      db.select({ id: branches.id, name: branches.name }).from(branches),
    ]);

  const rows = new Map<
    string | null,
    {
      omzet: number;
      totalHpp: number;
      expenses: number;
      losses: number;
      otherIncome: number;
      transactionCount: number;
    }
  >();
  const at = (branchId: string | null) => {
    let row = rows.get(branchId);
    if (!row) {
      row = {
        omzet: 0,
        totalHpp: 0,
        expenses: 0,
        losses: 0,
        otherIncome: 0,
        transactionCount: 0,
      };
      rows.set(branchId, row);
    }
    return row;
  };
  for (const row of sales) {
    const target = at(row.branchId);
    target.omzet += row.omzet;
    target.transactionCount += row.transactionCount;
    target.expenses += row.paymentFees;
  }
  for (const row of hpp) at(row.branchId).totalHpp += row.amount;
  for (const row of expenses) at(row.branchId).expenses += row.amount;
  for (const row of entries) {
    at(row.branchId).expenses += row.expense;
    at(row.branchId).otherIncome += row.income;
  }
  for (const row of supplies) at(row.branchId).expenses += row.amount;
  for (const row of losses.cashRows) at(row.branchId).losses += row.shortage;
  for (const row of losses.stockRows) {
    at(row.branchId).losses += row.wasteCost + row.missingCost;
  }

  const branchNames = new Map(names.map((branch) => [branch.id, branch.name]));
  return [...rows]
    .filter(([, row]) => Object.values(row).some((value) => value !== 0))
    .map(([branchId, row]) => ({
      branchId,
      branchName: branchId ? (branchNames.get(branchId) ?? "Cabang") : "Pusat",
      ...row,
      grossProfit: row.omzet - row.totalHpp,
      netProfit:
        row.omzet - row.totalHpp + row.otherIncome - row.expenses - row.losses,
    }))
    .sort(
      (a, b) =>
        Number(a.branchId === null) - Number(b.branchId === null) ||
        a.branchName.localeCompare(b.branchName, "id"),
    );
}

export type ProfitLossBranch = Awaited<
  ReturnType<typeof getProfitLossByBranch>
>[number];

/** Isi tiap baris laba rugi satu cabang, sampai ke catatan aslinya. */
export async function getProfitLossNotes(
  filters: FinanceFilters & { branchId: string },
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const shiftClauses = [
    eq(shifts.branchId, filters.branchId),
    gte(shifts.openedAt, from),
    lte(shifts.openedAt, to),
  ];
  const [expenseRows, entryRows, shortages, { stockRows }] = await Promise.all([
    db
      .select({
        category: sql<string>`coalesce(${expenseCategories.name}, 'Tanpa kategori')`,
        description: shiftExpenses.description,
        amount: shiftExpenses.amount,
        at: shiftExpenses.createdAt,
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
      .where(and(...shiftExpenseConditions(filters, "APPROVED"))),
    db
      .select({
        category: financeEntries.category,
        description: financeEntries.description,
        amount: financeEntries.amount,
        at: financeEntries.entryDate,
      })
      .from(financeEntries)
      .where(
        and(
          ...entryConditions(filters),
          eq(financeEntries.type, "EXPENSE"),
          notStockPurchase,
        ),
      ),
    db
      .select({
        staffName: users.name,
        at: shifts.openedAt,
        amount: sql<number>`-${settlementGap}`.mapWith(Number),
      })
      .from(shifts)
      .innerJoin(users, eq(users.id, shifts.staffId))
      .where(
        and(
          ...shiftClauses,
          eq(shifts.settlementStatus, "VERIFIED"),
          sql`${settlementGap} < 0`,
        ),
      )
      .orderBy(shifts.openedAt),
    getShiftLossesByBranch(filters),
  ]);
  const stock = new Map<
    string,
    { name: string; qty: number; amount: number; wasteQty: number; wasteAmount: number }
  >();
  for (const row of stockRows) {
    const item = stock.get(row.name) ?? {
      name: row.name,
      qty: 0,
      amount: 0,
      wasteQty: 0,
      wasteAmount: 0,
    };
    item.qty += row.missingQty;
    item.amount += row.missingCost;
    item.wasteQty += row.wasteQty;
    item.wasteAmount += row.wasteCost;
    stock.set(row.name, item);
  }
  return {
    expenses: [...expenseRows, ...entryRows].sort(
      (a, b) => a.at.getTime() - b.at.getTime(),
    ),
    shortages,
    stock: [...stock.values()].sort((a, b) => a.name.localeCompare(b.name, "id")),
  };
}

export type ProfitLossNotes = Awaited<ReturnType<typeof getProfitLossNotes>>;
