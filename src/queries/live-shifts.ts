import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  restockRequests,
  shiftExpenses,
  shiftStock,
  shifts,
  stockAllocations,
  transactions,
} from "@/db/schema";
import { CASH_TO_QRIS_ANOMALY_THRESHOLD } from "@/lib/payment-method";
import {
  branchUnitCondition,
  cashPortion,
  cashToQrisChangeCount as cashToQrisChangeCountSql,
  nonCashPortion,
  shiftHandoverUnconfirmed,
  shiftStaffNames,
} from "./shared";

/** Batas sisa stok yang dianggap menipis (H09). */
export const LIVE_LOW_STOCK_THRESHOLD = 5;
/** Jumlah produk kritis yang ditampilkan per kartu shift. */
export const LIVE_LOW_STOCK_PREVIEW_LIMIT = 5;

export type LiveShiftStockAlert = {
  productName: string;
  remaining: number;
};

export type LiveOpenShift = {
  id: string;
  branchId: string;
  branchName: string;
  businessUnitId: string;
  businessUnitName: string;
  staffId: string;
  staffName: string;
  openedAt: string;
  openingCash: number;
  isFallbackAllocation: boolean;
  handoverUnconfirmed: boolean;
  allocationStatus: string | null;
  allocationHasDiscrepancy: boolean;
  cashToQrisChangeCount: number;
  pendingRestockRequestsCount: number;
  pendingIncomingRestocksCount: number;
  cashSales: number;
  qrisSales: number;
  totalSales: number;
  transactionCount: number;
  pendingExpensesCount: number;
  pendingExpensesTotal: number;
  approvedExpensesTotal: number;
  /** Kas seharusnya saat ini: modal + tunai − pengeluaran yang dihitung. */
  expectedCash: number;
  totalStock: number;
  totalSold: number;
  totalRemaining: number;
  lowStockCount: number;
  outOfStockCount: number;
  lowStockProducts: LiveShiftStockAlert[];
  /** Semua produk shift; dipakai form tutup paksa untuk menghitung sisa. */
  stock: { id: string; productName: string; remaining: number }[];
  /** Ada anomali yang perlu perhatian admin (fallback, selisih, atau koreksi bayar). */
  hasAnomaly: boolean;
};

const stockRemaining = sql`(${shiftStock.openingStock} + ${shiftStock.restockedQty} - ${shiftStock.soldQty})`;

function attentionScore(shift: LiveOpenShift) {
  return (
    (shift.outOfStockCount > 0 ? 8 : 0) +
    (shift.pendingRestockRequestsCount > 0 ? 4 : 0) +
    (shift.hasAnomaly ? 2 : 0) +
    (shift.lowStockCount > 0 ? 1 : 0)
  );
}

/**
 * Seluruh shift `OPEN` beserta omzet berjalan, antrian restock, pengeluaran,
 * dan kesehatan stoknya untuk halaman Live Shift Berjalan (H09).
 *
 * Dua query saja: satu agregat per shift, lalu satu query ringan untuk sisa
 * stok per produk yang dikelompokkan di memori. Hasil diurutkan agar shift
 * yang butuh perhatian admin (stok habis, request restock, anomali) tampil dulu.
 */
export async function getLiveOpenShifts(
  businessUnitId?: string,
): Promise<LiveOpenShift[]> {
  const shiftClauses = [eq(shifts.status, "OPEN")];
  if (businessUnitId) {
    shiftClauses.push(branchUnitCondition(shifts.branchId, businessUnitId));
  }
  const [rows, stockRows] = await Promise.all([
    db
      .select({
        id: shifts.id,
        branchId: shifts.branchId,
        branchName: branches.name,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
        staffId: shifts.staffId,
        staffName: shiftStaffNames,
        openedAt: shifts.openedAt,
        openingCash: shifts.openingCash,
        isFallbackAllocation: shifts.isFallbackAllocation,
        handoverUnconfirmed: shiftHandoverUnconfirmed,
        allocationStatus: sql<string | null>`(
          select sa.status from stock_allocations sa
          where sa.shift_id = ${shifts.id} and sa.type = 'INITIAL'
          order by sa.created_at desc limit 1
        )`,
        allocationHasDiscrepancy: sql<boolean>`exists (
          select 1 from stock_allocation_items sai
          join stock_allocations sa on sa.id = sai.allocation_id
          where sa.shift_id = ${shifts.id}
            and sa.type = 'INITIAL'
            and sai.reported_qty is not null
            and sai.reported_qty <> sai.allocated_qty
        )`.mapWith(Boolean),
        cashToQrisChangeCount: cashToQrisChangeCountSql.mapWith(Number),
        pendingRestockRequestsCount: sql<number>`(
          select count(*) from ${restockRequests}
          where ${restockRequests.shiftId} = ${shifts.id}
            and ${restockRequests.status} = 'PENDING'
        )`.mapWith(Number),
        pendingIncomingRestocksCount: sql<number>`(
          select count(*) from ${stockAllocations}
          where ${stockAllocations.shiftId} = ${shifts.id}
            and ${stockAllocations.type} = 'RESTOCK'
            and ${stockAllocations.status} = 'PENDING'
        )`.mapWith(Number),
        cashSales: sql<number>`(
          select coalesce(sum(${cashPortion}), 0) from ${transactions}
          where ${transactions.shiftId} = ${shifts.id}
            and ${transactions.status} = 'COMPLETED'
        )`.mapWith(Number),
        qrisSales: sql<number>`(
          select coalesce(sum(${nonCashPortion}), 0) from ${transactions}
          where ${transactions.shiftId} = ${shifts.id}
            and ${transactions.status} = 'COMPLETED'
        )`.mapWith(Number),
        totalSales: sql<number>`(
          select coalesce(sum(${transactions.total}), 0) from ${transactions}
          where ${transactions.shiftId} = ${shifts.id}
            and ${transactions.status} = 'COMPLETED'
        )`.mapWith(Number),
        transactionCount: sql<number>`(
          select count(*) from ${transactions}
          where ${transactions.shiftId} = ${shifts.id}
            and ${transactions.status} = 'COMPLETED'
        )`.mapWith(Number),
        pendingExpensesCount: sql<number>`(
          select count(*) from ${shiftExpenses}
          where ${shiftExpenses.shiftId} = ${shifts.id}
            and ${shiftExpenses.status} = 'PENDING'
        )`.mapWith(Number),
        approvedExpensesTotal: sql<number>`(
          select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses}
          where ${shiftExpenses.shiftId} = ${shifts.id}
            and ${shiftExpenses.status} = 'APPROVED'
        )`.mapWith(Number),
        pendingExpensesTotal: sql<number>`(
          select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses}
          where ${shiftExpenses.shiftId} = ${shifts.id}
            and ${shiftExpenses.status} = 'PENDING'
        )`.mapWith(Number),
        totalStock: sql<number>`(
          select coalesce(sum(${shiftStock.openingStock} + ${shiftStock.restockedQty}), 0)
          from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id}
        )`.mapWith(Number),
        totalSold: sql<number>`(
          select coalesce(sum(${shiftStock.soldQty}), 0)
          from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id}
        )`.mapWith(Number),
        totalRemaining: sql<number>`(
          select coalesce(sum(${stockRemaining}), 0)
          from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id}
        )`.mapWith(Number),
        lowStockCount: sql<number>`(
          select count(*) from ${shiftStock}
          where ${shiftStock.shiftId} = ${shifts.id}
            and ${stockRemaining} > 0 and ${stockRemaining} <= ${LIVE_LOW_STOCK_THRESHOLD}
        )`.mapWith(Number),
        outOfStockCount: sql<number>`(
          select count(*) from ${shiftStock}
          where ${shiftStock.shiftId} = ${shifts.id}
            and ${stockRemaining} <= 0
        )`.mapWith(Number),
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(and(...shiftClauses))
      .orderBy(asc(shifts.openedAt)),
    db
      .select({
        id: shiftStock.id,
        shiftId: shiftStock.shiftId,
        productName: shiftStock.productName,
        remaining: stockRemaining.mapWith(Number),
      })
      .from(shiftStock)
      .innerJoin(shifts, eq(shifts.id, shiftStock.shiftId))
      .where(and(...shiftClauses))
      .orderBy(asc(stockRemaining), asc(shiftStock.productName)),
  ]);

  const alertsByShift = new Map<string, LiveShiftStockAlert[]>();
  const stockByShift = new Map<string, LiveOpenShift["stock"]>();
  for (const row of stockRows) {
    const stock = stockByShift.get(row.shiftId) ?? [];
    stock.push({
      id: row.id,
      productName: row.productName,
      remaining: row.remaining,
    });
    stockByShift.set(row.shiftId, stock);

    if (row.remaining > LIVE_LOW_STOCK_THRESHOLD) continue;
    const list = alertsByShift.get(row.shiftId) ?? [];
    if (list.length >= LIVE_LOW_STOCK_PREVIEW_LIMIT) continue;
    list.push({ productName: row.productName, remaining: row.remaining });
    alertsByShift.set(row.shiftId, list);
  }

  return rows
    .map((row) => {
      const hasAnomaly =
        row.isFallbackAllocation ||
        row.handoverUnconfirmed ||
        row.allocationStatus === "DISCREPANCY" ||
        row.allocationHasDiscrepancy ||
        row.cashToQrisChangeCount > CASH_TO_QRIS_ANOMALY_THRESHOLD;

      return {
        ...row,
        openedAt: row.openedAt.toISOString(),
        expectedCash:
          row.openingCash +
          row.cashSales -
          row.pendingExpensesTotal -
          row.approvedExpensesTotal,
        hasAnomaly,
        lowStockProducts: alertsByShift.get(row.id) ?? [],
        stock: stockByShift.get(row.id) ?? [],
      };
    })
    .sort(
      (a, b) =>
        attentionScore(b) - attentionScore(a) ||
        new Date(a.openedAt).getTime() - new Date(b.openedAt).getTime(),
    );
}
