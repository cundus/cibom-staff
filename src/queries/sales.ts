import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, transactionItems, transactions, users } from "@/db/schema";
import {
  salesSumColumns,
  transactionConditions,
  type DateFilter,
  type SalesMetrics,
} from "./shared";

export async function getSalesMetrics(filters: DateFilter): Promise<SalesMetrics> {
  const condition = transactionConditions(filters);
  const [[sales], [items]] = await Promise.all([
    db.select(salesSumColumns).from(transactions).where(condition),
    db
      .select({
        totalItemsSold:
          sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
            Number,
          ),
      })
      .from(transactionItems)
      .innerJoin(
        transactions,
        eq(transactions.id, transactionItems.transactionId),
      )
      .where(condition),
  ]);

  return {
    totalSales: sales?.totalSales ?? 0,
    totalCashSales: sales?.totalCashSales ?? 0,
    totalQrisSales: sales?.totalQrisSales ?? 0,
    totalTransactions: sales?.totalTransactions ?? 0,
    totalItemsSold: items?.totalItemsSold ?? 0,
  };
}

/** Omzet dan jumlah transaksi per hari (zona Jakarta). Hari tanpa transaksi tidak muncul. */
export async function getDailySeries(filters: DateFilter) {
  const condition = transactionConditions(filters);
  const day = sql<string>`to_char(timezone('Asia/Jakarta', ${transactions.createdAt})::date, 'YYYY-MM-DD')`;
  return db
    .select({
      date: day,
      total: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
        Number,
      ),
      count: sql<number>`count(*)`.mapWith(Number),
    })
    .from(transactions)
    .where(condition)
    .groupBy(day)
    .orderBy(day);
}

export async function getTopProducts(filters: DateFilter, limit = 5) {
  const condition = transactionConditions(filters);
  return db
    .select({
      productName: transactionItems.productName,
      quantity: sql<number>`sum(${transactionItems.quantity})`.mapWith(Number),
      revenue: sql<number>`sum(${transactionItems.subtotal})`.mapWith(Number),
    })
    .from(transactionItems)
    .innerJoin(
      transactions,
      eq(transactions.id, transactionItems.transactionId),
    )
    .where(condition)
    .groupBy(transactionItems.productName)
    .orderBy(desc(sql`sum(${transactionItems.quantity})`))
    .limit(limit);
}

export async function getRecentTransactionList(filters: DateFilter, limit = 10) {
  const condition = transactionConditions(filters);
  const rows = await db
    .select({
      id: transactions.id,
      invoiceNumber: transactions.invoiceNumber,
      total: transactions.total,
      paymentMethod: transactions.paymentMethod,
      createdAt: transactions.createdAt,
      staffName: users.name,
      branchName: branches.name,
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.staffId))
    .innerJoin(branches, eq(branches.id, transactions.branchId))
    .where(condition)
    .orderBy(desc(transactions.createdAt))
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));
}

/** Omzet per cabang dalam rentang filter. */
export async function getBranchSales(filters: DateFilter) {
  return db
    .select({
      branchId: branches.id,
      branchName: branches.name,
      totalSales:
        sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
      transactionCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(transactions)
    .innerJoin(branches, eq(branches.id, transactions.branchId))
    .where(transactionConditions(filters))
    .groupBy(branches.id, branches.name)
    .orderBy(desc(sql`sum(${transactions.total})`));
}

/** Transaksi mentah untuk ekspor CSV. Ambil `limit` baris lalu cek overflow di pemanggil. */
export async function getTransactionsForExport(filters: DateFilter, limit: number) {
  return db
    .select({
      shiftId: transactions.shiftId,
      invoiceNumber: transactions.invoiceNumber,
      createdAt: transactions.createdAt,
      branchName: branches.name,
      staffName: users.name,
      paymentMethod: transactions.paymentMethod,
      total: transactions.total,
      cashReceived: transactions.cashReceived,
      changeAmount: transactions.changeAmount,
      note: transactions.note,
    })
    .from(transactions)
    .innerJoin(branches, eq(branches.id, transactions.branchId))
    .innerJoin(users, eq(users.id, transactions.staffId))
    .where(transactionConditions(filters))
    .orderBy(desc(transactions.createdAt))
    .limit(limit);
}
