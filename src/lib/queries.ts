import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  products,
  shiftStock,
  shiftExpenses,
  shifts,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import { calculateExpectedCash } from "./shift-cash";
import { jakartaDateKey, jakartaRange } from "./format";

type DateFilter = {
  from: Date;
  to: Date;
  branchId?: string;
  staffId?: string;
};

type SalesMetrics = {
  totalSales: number;
  totalCashSales: number;
  totalQrisSales: number;
  totalTransactions: number;
  totalItemsSold: number;
};

type TransactionSummary = {
  id: string;
  invoiceNumber: string;
  paymentMethod: "CASH" | "QRIS";
  total: number;
  cashReceived: number;
  changeAmount: number;
  note: string | null;
  createdAt: string;
  items: {
    productName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }[];
};

type ShiftTotals = SalesMetrics & {
  totalExpenses: number;
  expectedCash: number;
};

function transactionConditions(filters: DateFilter) {
  const clauses: SQL[] = [
    gte(transactions.createdAt, filters.from),
    lte(transactions.createdAt, filters.to),
  ];
  if (filters.branchId) clauses.push(eq(transactions.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(transactions.staffId, filters.staffId));
  return and(...clauses);
}

export async function getShiftTotals(shiftId: string): Promise<ShiftTotals> {
  const [[sales], [items], [expenses]] = await Promise.all([
    db
      .select({
        totalSales:
          sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
        totalCashSales:
          sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.total} else 0 end), 0)`.mapWith(
            Number,
          ),
        totalQrisSales:
          sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'QRIS' then ${transactions.total} else 0 end), 0)`.mapWith(
            Number,
          ),
        totalTransactions: sql<number>`count(*)`.mapWith(Number),
      })
      .from(transactions)
      .where(eq(transactions.shiftId, shiftId)),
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
      .where(eq(transactions.shiftId, shiftId)),
    db
      .select({
        totalExpenses:
          sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.shiftId, shiftId)),
  ]);

  return {
    totalSales: sales?.totalSales ?? 0,
    totalCashSales: sales?.totalCashSales ?? 0,
    totalQrisSales: sales?.totalQrisSales ?? 0,
    totalTransactions: sales?.totalTransactions ?? 0,
    totalItemsSold: items?.totalItemsSold ?? 0,
    totalExpenses: expenses?.totalExpenses ?? 0,
    expectedCash: 0,
  };
}

async function getTransactionSummaries(
  shiftId: string,
  limit = 20,
): Promise<TransactionSummary[]> {
  const rows = await db
    .select({
      id: transactions.id,
      invoiceNumber: transactions.invoiceNumber,
      paymentMethod: transactions.paymentMethod,
      total: transactions.total,
      cashReceived: transactions.cashReceived,
      changeAmount: transactions.changeAmount,
      note: transactions.note,
      createdAt: transactions.createdAt,
    })
    .from(transactions)
    .where(eq(transactions.shiftId, shiftId))
    .orderBy(desc(transactions.createdAt))
    .limit(limit);

  if (rows.length === 0) return [];

  const itemRows = await db
    .select({
      transactionId: transactionItems.transactionId,
      productName: transactionItems.productName,
      quantity: transactionItems.quantity,
      unitPrice: transactionItems.unitPrice,
      subtotal: transactionItems.subtotal,
    })
    .from(transactionItems)
    .where(
      inArray(
        transactionItems.transactionId,
        rows.map((row) => row.id),
      ),
    );

  const itemsByTransaction = new Map<string, TransactionSummary["items"]>();
  for (const item of itemRows) {
    const existing = itemsByTransaction.get(item.transactionId) ?? [];
    existing.push({
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      subtotal: item.subtotal,
    });
    itemsByTransaction.set(item.transactionId, existing);
  }

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    items: itemsByTransaction.get(row.id) ?? [],
  }));
}

async function getShiftExpenses(shiftId: string) {
  const rows = await db
    .select()
    .from(shiftExpenses)
    .where(eq(shiftExpenses.shiftId, shiftId))
    .orderBy(desc(shiftExpenses.createdAt));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export type ShiftExpense = Awaited<ReturnType<typeof getShiftExpenses>>[number];

export type OpenShiftData = {
  id: string;
  status: "OPEN";
  openingCash: number;
  openedAt: string;
  branch: { id: string; name: string; address: string | null };
  staff: { id: string; name: string };
  totals: ShiftTotals;
  expectedCash: number;
  stock: {
    id: string;
    productId: string | null;
    productName: string;
    category: string;
    unitPrice: number;
    openingStock: number;
    soldQty: number;
    remaining: number;
  }[];
  recentTransactions: TransactionSummary[];
  expenses: ShiftExpense[];
};

export async function getActiveShift(
  staffId: string,
): Promise<OpenShiftData | null> {
  const [row] = await db
    .select({
      shift: shifts,
      branch: branches,
      staff: users,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shifts.staffId))
    .where(and(eq(shifts.staffId, staffId), eq(shifts.status, "OPEN")))
    .limit(1);

  if (!row) return null;

  // Stock, totals, and recent transactions only depend on the shift id, so
  // they can all be fetched in one concurrent batch.
  const [stock, totals, recentTransactions, expenses] = await Promise.all([
    db
      .select()
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, row.shift.id))
      .orderBy(shiftStock.sortOrder),
    getShiftTotals(row.shift.id),
    getTransactionSummaries(row.shift.id, 8),
    getShiftExpenses(row.shift.id),
  ]);
  totals.expectedCash = calculateExpectedCash(
    row.shift.openingCash,
    totals.totalCashSales,
    totals.totalExpenses,
  );

  return {
    id: row.shift.id,
    status: "OPEN",
    openingCash: row.shift.openingCash,
    openedAt: row.shift.openedAt.toISOString(),
    branch: {
      id: row.branch.id,
      name: row.branch.name,
      address: row.branch.address,
    },
    staff: { id: row.staff.id, name: row.staff.name },
    totals,
    expectedCash: totals.expectedCash,
    stock: stock.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      category: item.category,
      unitPrice: item.unitPrice,
      openingStock: item.openingStock,
      soldQty: item.soldQty,
      remaining: Math.max(0, item.openingStock - item.soldQty),
    })),
    recentTransactions,
    expenses,
  };
}

export type ShiftDetail = {
  id: string;
  status: "OPEN" | "CLOSED";
  openingCash: number;
  closingCash: number | null;
  expectedCash: number | null;
  cashDifference: number | null;
  notes: string | null;
  openedAt: string;
  closedAt: string | null;
  branch: { id: string; name: string; address: string | null };
  staff: { id: string; name: string; username: string };
  totals: ShiftTotals;
  stock: {
    id: string;
    productName: string;
    category: string;
    unitPrice: number;
    openingStock: number;
    soldQty: number;
    remaining: number;
  }[];
  transactions: TransactionSummary[];
  expenses: ShiftExpense[];
};

export async function getShiftDetail(
  shiftId: string,
): Promise<ShiftDetail | null> {
  const [row] = await db
    .select({ shift: shifts, branch: branches, staff: users })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shifts.staffId))
    .where(eq(shifts.id, shiftId))
    .limit(1);

  if (!row) return null;

  const [stock, totals, shiftTransactions, expenses] = await Promise.all([
    db
      .select()
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shiftId))
      .orderBy(shiftStock.sortOrder),
    getShiftTotals(shiftId),
    getTransactionSummaries(shiftId, 200),
    getShiftExpenses(shiftId),
  ]);

  totals.expectedCash =
    row.shift.expectedCash ??
    calculateExpectedCash(
      row.shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );

  return {
    id: row.shift.id,
    status: row.shift.status,
    openingCash: row.shift.openingCash,
    closingCash: row.shift.closingCash,
    expectedCash: totals.expectedCash,
    cashDifference:
      row.shift.cashDifference ??
      (row.shift.closingCash !== null
        ? row.shift.closingCash - totals.expectedCash
        : null),
    notes: row.shift.notes,
    openedAt: row.shift.openedAt.toISOString(),
    closedAt: row.shift.closedAt?.toISOString() ?? null,
    branch: {
      id: row.branch.id,
      name: row.branch.name,
      address: row.branch.address,
    },
    staff: {
      id: row.staff.id,
      name: row.staff.name,
      username: row.staff.username,
    },
    totals,
    stock: stock.map((item) => ({
      id: item.id,
      productName: item.productName,
      category: item.category,
      unitPrice: item.unitPrice,
      openingStock: item.openingStock,
      soldQty: item.soldQty,
      remaining: Math.max(0, item.openingStock - item.soldQty),
    })),
    transactions: shiftTransactions,
    expenses,
  };
}

export async function getBranchOptions() {
  return db
    .select({ id: branches.id, name: branches.name, address: branches.address })
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(branches.name);
}

export async function getProductOptions() {
  return db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
    })
    .from(products)
    .where(eq(products.isActive, true))
    .orderBy(products.category, products.name);
}

async function getSalesMetrics(filters: DateFilter): Promise<SalesMetrics> {
  const condition = transactionConditions(filters);
  const [[sales], [items]] = await Promise.all([
    db
      .select({
        totalSales:
          sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
        totalCashSales:
          sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.total} else 0 end), 0)`.mapWith(
            Number,
          ),
        totalQrisSales:
          sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'QRIS' then ${transactions.total} else 0 end), 0)`.mapWith(
            Number,
          ),
        totalTransactions: sql<number>`count(*)`.mapWith(Number),
      })
      .from(transactions)
      .where(condition),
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

export async function getStaffDashboardData(staffId: string) {
  const todayKey = jakartaDateKey();
  const { from, to } = jakartaRange(todayKey, todayKey);
  const weekAgo = jakartaRange(
    jakartaDateKey(new Date(Date.now() - 6 * 86_400_000)),
    todayKey,
  );

  // Nothing below depends on another query, so request everything at once
  // instead of serially to keep the dashboard at one database round-trip
  // depth per aggregation.
  const [activeShift, today, [lastClosed], week] = await Promise.all([
    getActiveShift(staffId),
    getSalesMetrics({ from, to, staffId }),
    db
      .select({
        id: shifts.id,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        totalSales: shifts.totalSales,
        totalTransactions: shifts.totalTransactions,
        cashDifference: shifts.cashDifference,
        openingCash: shifts.openingCash,
        branchName: branches.name,
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(and(eq(shifts.staffId, staffId), eq(shifts.status, "CLOSED")))
      .orderBy(desc(shifts.openedAt))
      .limit(1),
    getSalesMetrics({
      from: weekAgo.from,
      to: weekAgo.to,
      staffId,
    }),
  ]);

  return {
    activeShift,
    today,
    week,
    lastClosed: lastClosed
      ? {
          ...lastClosed,
          openedAt: lastClosed.openedAt.toISOString(),
          closedAt: lastClosed.closedAt?.toISOString() ?? null,
        }
      : null,
  };
}

async function getDailySeries(filters: DateFilter) {
  const condition = transactionConditions(filters);
  const day = sql<string>`to_char(timezone('Asia/Jakarta', ${transactions.createdAt})::date, 'YYYY-MM-DD')`;
  const rows = await db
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

  return rows;
}

async function getTopProducts(filters: DateFilter, limit = 5) {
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

async function getRecentTransactionList(filters: DateFilter, limit = 10) {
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

export async function getAdminDashboardData() {
  const todayKey = jakartaDateKey();
  const range = jakartaRange(todayKey, todayKey);
  const weekStartKey = jakartaDateKey(
    new Date(Date.now() - 6 * 86_400_000),
  );
  const weekRange = jakartaRange(weekStartKey, todayKey);

  // The dashboard is read-only and every query is independent, so fetch the
  // whole snapshot in a single concurrent batch.
  const [
    today,
    week,
    series,
    topProducts,
    recentTransactions,
    activeShiftRows,
    [staffCount],
    [closedToday],
    [branchCount],
  ] = await Promise.all([
    getSalesMetrics(range),
    getSalesMetrics(weekRange),
    getDailySeries(weekRange),
    getTopProducts(range, 5),
    getRecentTransactionList(range, 6),
    db
      .select({
        id: shifts.id,
        openedAt: shifts.openedAt,
        openingCash: shifts.openingCash,
        staffName: users.name,
        branchName: branches.name,
        sales: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
          Number,
        ),
        transactionCount:
          sql<number>`count(${transactions.id})`.mapWith(Number),
      })
      .from(shifts)
      .innerJoin(users, eq(users.id, shifts.staffId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .leftJoin(transactions, eq(transactions.shiftId, shifts.id))
      .where(eq(shifts.status, "OPEN"))
      .groupBy(
        shifts.id,
        shifts.openedAt,
        shifts.openingCash,
        users.name,
        branches.name,
      )
      .orderBy(desc(shifts.openedAt)),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(users)
      .where(and(eq(users.role, "STAFF"), eq(users.isActive, true))),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(shifts)
      .where(
        and(
          eq(shifts.status, "CLOSED"),
          gte(shifts.closedAt, range.from),
          lte(shifts.closedAt, range.to),
        ),
      ),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(branches)
      .where(eq(branches.isActive, true)),
  ]);

  return {
    today,
    week,
    series,
    topProducts,
    recentTransactions,
    activeShifts: activeShiftRows.map((row) => ({
      ...row,
      openedAt: row.openedAt.toISOString(),
    })),
    staffCount: staffCount?.count ?? 0,
    closedToday: closedToday?.count ?? 0,
    branchCount: branchCount?.count ?? 0,
    activeShiftCount: activeShiftRows.length,
    todayKey,
    weekStartKey,
  };
}

export type ReportFilters = {
  fromKey: string;
  toKey: string;
  branchId?: string;
  staffId?: string;
};

export async function getReportExpenses(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
  ];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));

  return db
    .select({
      id: shiftExpenses.id,
      shiftId: shiftExpenses.shiftId,
      description: shiftExpenses.description,
      amount: shiftExpenses.amount,
      createdAt: shiftExpenses.createdAt,
      branchId: shifts.branchId,
      branchName: branches.name,
      staffName: users.name,
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shifts.staffId))
    .where(and(...clauses))
    .orderBy(desc(shiftExpenses.createdAt));
}

export async function getReportData(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const dateFilter: DateFilter = {
    from,
    to,
    branchId: filters.branchId,
    staffId: filters.staffId,
  };

  const shiftClauses: SQL[] = [
    gte(shifts.openedAt, from),
    lte(shifts.openedAt, to),
  ];
  if (filters.branchId) shiftClauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) shiftClauses.push(eq(shifts.staffId, filters.staffId));

  const [
    metrics,
    series,
    topProducts,
    recentTransactions,
    shiftRows,
    branchRows,
    staffOptions,
    branchOptions,
    expenses,
  ] = await Promise.all([
    getSalesMetrics(dateFilter),
    getDailySeries(dateFilter),
    getTopProducts(dateFilter, 8),
    getRecentTransactionList(dateFilter, 12),
    db
      .select({
        id: shifts.id,
        status: shifts.status,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        openingCash: shifts.openingCash,
        closingCash: shifts.closingCash,
        cashDifference: shifts.cashDifference,
        totalSales: shifts.totalSales,
        totalTransactions: shifts.totalTransactions,
        totalExpenses: sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id})`.mapWith(Number),
        staffName: users.name,
        branchName: branches.name,
      })
      .from(shifts)
      .innerJoin(users, eq(users.id, shifts.staffId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(and(...shiftClauses))
      .orderBy(desc(shifts.openedAt)),
    db
      .select({
        branchId: branches.id,
        branchName: branches.name,
        totalSales:
          sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
        transactionCount: sql<number>`count(*)`.mapWith(Number),
      })
      .from(transactions)
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .where(transactionConditions(dateFilter))
      .groupBy(branches.id, branches.name)
      .orderBy(desc(sql`sum(${transactions.total})`)),
    db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.role, "STAFF"))
      .orderBy(users.name),
    db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .orderBy(branches.name),
    getReportExpenses(filters),
  ]);

  // Active shifts keep their live totals in the transactions table, so derive
  // per-shift totals instead of relying only on the closed-shift snapshot.
  const shiftAggregates =
    shiftRows.length > 0
      ? await db
          .select({
            shiftId: transactions.shiftId,
            totalSales:
              sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
                Number,
              ),
            totalTransactions: sql<number>`count(*)`.mapWith(Number),
          })
          .from(transactions)
          .where(
            inArray(
              transactions.shiftId,
              shiftRows.map((row) => row.id),
            ),
          )
          .groupBy(transactions.shiftId)
      : [];
  const aggregateByShift = new Map(
    shiftAggregates.map((row) => [row.shiftId, row]),
  );

  const closedShifts = shiftRows.filter((row) => row.status === "CLOSED");
  const cashVariance = closedShifts.reduce(
    (sum, row) => sum + (row.cashDifference ?? 0),
    0,
  );
  const totalExpenses = expenses.reduce((sum, row) => sum + row.amount, 0);
  const branchesWithExpenses = new Map(
    branchRows.map((row) => [row.branchId, { ...row, totalExpenses: 0 }]),
  );
  for (const expense of expenses) {
    const branch = branchesWithExpenses.get(expense.branchId) ?? {
      branchId: expense.branchId,
      branchName: expense.branchName,
      totalSales: 0,
      transactionCount: 0,
      totalExpenses: 0,
    };
    branch.totalExpenses += expense.amount;
    branchesWithExpenses.set(expense.branchId, branch);
  }

  return {
    filters,
    metrics: {
      ...metrics,
      totalExpenses,
      netSales: metrics.totalSales - totalExpenses,
    },
    series,
    topProducts,
    recentTransactions,
    expenses: expenses.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    branchRows: [...branchesWithExpenses.values()]
      .map((row) => ({ ...row, netSales: row.totalSales - row.totalExpenses }))
      .sort((a, b) => b.totalSales - a.totalSales),
    shifts: shiftRows.map((row) => {
      const aggregate = aggregateByShift.get(row.id);
      return {
        ...row,
        totalSales: aggregate?.totalSales ?? row.totalSales,
        netSales: (aggregate?.totalSales ?? row.totalSales) - row.totalExpenses,
        totalTransactions:
          aggregate?.totalTransactions ?? row.totalTransactions,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
      };
    }),
    cashVariance,
    closedShiftCount: closedShifts.length,
    activeShiftCount: shiftRows.length - closedShifts.length,
    staffOptions,
    branchOptions,
  };
}

export function fillDailySeries(
  fromKey: string,
  toKey: string,
  rows: { date: string; total: number; count: number }[],
) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const result: { date: string; total: number; count: number }[] = [];
  let cursor = new Date(`${fromKey}T12:00:00+07:00`).getTime();
  const end = new Date(`${toKey}T12:00:00+07:00`).getTime();
  let guard = 0;

  while (cursor <= end && guard < 100) {
    const key = jakartaDateKey(new Date(cursor));
    const row = byDate.get(key);
    result.push({ date: key, total: row?.total ?? 0, count: row?.count ?? 0 });
    cursor += 86_400_000;
    guard++;
  }
  return result;
}

export async function getStaffShiftHistory(staffId: string, limit = 30) {
  const rows = await db
    .select({
      id: shifts.id,
      status: shifts.status,
      openedAt: shifts.openedAt,
      closedAt: shifts.closedAt,
      openingCash: shifts.openingCash,
      closingCash: shifts.closingCash,
      cashDifference: shifts.cashDifference,
      totalSales: shifts.totalSales,
      totalCashSales: shifts.totalCashSales,
      totalQrisSales: shifts.totalQrisSales,
      totalTransactions: shifts.totalTransactions,
      totalItemsSold: shifts.totalItemsSold,
      branchName: branches.name,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(eq(shifts.staffId, staffId))
    .orderBy(desc(shifts.openedAt))
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
  }));
}

export async function getStaffList() {
  const [rows, shiftCounts] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.role, "STAFF"))
      .orderBy(desc(users.createdAt)),
    db
      .select({
        staffId: shifts.staffId,
        totalShifts: sql<number>`count(*)`.mapWith(Number),
        totalSales:
          sql<number>`coalesce(sum(${shifts.totalSales}), 0)`.mapWith(Number),
      })
      .from(shifts)
      .groupBy(shifts.staffId),
  ]);

  const countsByStaff = new Map(
    shiftCounts.map((row) => [row.staffId, row]),
  );

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    totalShifts: countsByStaff.get(row.id)?.totalShifts ?? 0,
    totalSales: countsByStaff.get(row.id)?.totalSales ?? 0,
  }));
}

export async function getBranchList() {
  const [rows, counts] = await Promise.all([
    db
      .select({
        id: branches.id,
        name: branches.name,
        address: branches.address,
        isActive: branches.isActive,
        createdAt: branches.createdAt,
        createdByName: users.name,
      })
      .from(branches)
      .leftJoin(users, eq(users.id, branches.createdById))
      .orderBy(branches.name),
    db
      .select({
        branchId: shifts.branchId,
        totalShifts: sql<number>`count(*)`.mapWith(Number),
        totalSales:
          sql<number>`coalesce(sum(${shifts.totalSales}), 0)`.mapWith(Number),
      })
      .from(shifts)
      .groupBy(shifts.branchId),
  ]);

  const countsByBranch = new Map(counts.map((row) => [row.branchId, row]));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    totalShifts: countsByBranch.get(row.id)?.totalShifts ?? 0,
    totalSales: countsByBranch.get(row.id)?.totalSales ?? 0,
  }));
}

export async function getProductList() {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
      isActive: products.isActive,
      createdAt: products.createdAt,
      createdByName: users.name,
    })
    .from(products)
    .leftJoin(users, eq(users.id, products.createdById))
    .orderBy(products.category, products.name);

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));
}

export type StaffMember = Awaited<ReturnType<typeof getStaffList>>[number];
export type BranchRow = Awaited<ReturnType<typeof getBranchList>>[number];
export type ProductRow = Awaited<ReturnType<typeof getProductList>>[number];
export type StaffShiftRow = Awaited<
  ReturnType<typeof getStaffShiftHistory>
>[number];

export const REPORT_SHIFT_SORT_KEYS = [
  "openedAt",
  "staffName",
  "branchName",
  "totalSales",
  "netSales",
  "cashDifference",
] as const;
export type ReportShiftSortKey = (typeof REPORT_SHIFT_SORT_KEYS)[number];

/**
 * Daftar shift untuk halaman detail laporan, dengan sorting, pencarian
 * (nama staff/cabang), dan pagination di database. Omzet dan jumlah transaksi
 * dihitung langsung dari tabel transaksi agar shift aktif ikut akurat.
 */
export async function listReportShifts(
  filters: ReportFilters,
  table: {
    sort: ReportShiftSortKey | null;
    dir: "asc" | "desc";
    q: string;
    pageSize: number;
    offset: number;
  },
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [gte(shifts.openedAt, from), lte(shifts.openedAt, to)];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));
  if (table.q) {
    const pattern = `%${table.q.replace(/[\\%_]/g, "\\$&")}%`;
    clauses.push(
      or(ilike(users.name, pattern), ilike(branches.name, pattern)) as SQL,
    );
  }
  const where = and(...clauses);

  const totalSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id})`;
  const totalTransactions = sql<number>`(select count(*) from ${transactions} where ${transactions.shiftId} = ${shifts.id})`;
  const totalExpenses = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id})`;
  const netSales = sql<number>`(${totalSales} - ${totalExpenses})`;

  const sortExpressions: Record<ReportShiftSortKey, SQL | AnyPgColumn> = {
    openedAt: shifts.openedAt,
    staffName: sql`lower(${users.name})`,
    branchName: sql`lower(${branches.name})`,
    totalSales,
    netSales,
    cashDifference: shifts.cashDifference,
  };
  const sortExpression = sortExpressions[table.sort ?? "openedAt"];
  const order =
    table.dir === "asc"
      ? sql`${sortExpression} asc nulls last`
      : sql`${sortExpression} desc nulls last`;

  const [rows, [{ count }]] = await Promise.all([
    db
      .select({
        id: shifts.id,
        status: shifts.status,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        cashDifference: shifts.cashDifference,
        totalSales: totalSales.mapWith(Number),
        totalTransactions: totalTransactions.mapWith(Number),
        totalExpenses: totalExpenses.mapWith(Number),
        netSales: netSales.mapWith(Number),
        staffName: users.name,
        branchName: branches.name,
      })
      .from(shifts)
      .innerJoin(users, eq(users.id, shifts.staffId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where)
      .orderBy(order, desc(shifts.id))
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(shifts)
      .innerJoin(users, eq(users.id, shifts.staffId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      openedAt: row.openedAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
    })),
    total: count,
  };
}

/** Pilihan cabang dan staff untuk label/filter halaman laporan. */
export async function getReportFilterOptions() {
  const [branchOptions, staffOptions] = await Promise.all([
    db
      .select({ id: branches.id, name: branches.name })
      .from(branches)
      .orderBy(branches.name),
    db
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.role, "STAFF"))
      .orderBy(users.name),
  ]);
  return { branchOptions, staffOptions };
}
