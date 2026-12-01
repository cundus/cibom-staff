import {
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  products,
  shiftExpenses,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import { jakartaRange } from "@/lib/format";
import { getAllBranchOptions } from "./branches";
import { soldProductKey, soldProductName } from "./sales";
import {
  likePattern,
  transactionConditions,
  type ReportFilters,
  type TableQuery,
} from "./shared";
import { getStaffOptions } from "./users";

function shiftFilterClauses(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [gte(shifts.openedAt, from), lte(shifts.openedAt, to)];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));
  return clauses;
}

function orderSql(expression: SQL | AnyPgColumn, dir: "asc" | "desc") {
  return dir === "asc"
    ? sql`${expression} asc nulls last`
    : sql`${expression} desc nulls last`;
}

/** Subquery total pengeluaran per shift (dipakai sebagai kolom). */
const shiftExpenseTotal = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id})`;

/** Filter pengeluaran: waktu catat dalam rentang, plus cabang/staff shift-nya. */
function expenseFilterClauses(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
  ];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));
  return clauses;
}

/** Daftar pengeluaran terbaru. Isi `limit` bila tidak butuh semua baris. */
export async function getReportExpenses(filters: ReportFilters, limit?: number) {
  const query = db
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
    .where(and(...expenseFilterClauses(filters)))
    .orderBy(desc(shiftExpenses.createdAt));
  return limit === undefined ? query : query.limit(limit);
}

/** Total dan jumlah pengeluaran per cabang, dihitung di database. */
export async function getExpenseTotalsByBranch(filters: ReportFilters) {
  return db
    .select({
      branchId: shifts.branchId,
      branchName: branches.name,
      totalExpenses:
        sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      expenseCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(...expenseFilterClauses(filters)))
    .groupBy(shifts.branchId, branches.name);
}

/** Total pengeluaran per tanggal (Asia/Jakarta, `yyyy-MM-dd`). */
export async function getExpenseTotalsByDay(filters: ReportFilters) {
  const day = sql<string>`to_char(${shiftExpenses.createdAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  return db
    .select({
      date: day,
      totalExpenses:
        sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .where(and(...expenseFilterClauses(filters)))
    .groupBy(day);
}

/** Cabang aktif (atau satu cabang sesuai filter) sebagai dasar laporan per cabang. */
export async function getActiveReportBranches(filters: ReportFilters) {
  return db
    .select({ branchId: branches.id, branchName: branches.name })
    .from(branches)
    .where(
      filters.branchId
        ? eq(branches.id, filters.branchId)
        : eq(branches.isActive, true),
    )
    .orderBy(branches.name);
}

/**
 * Per cabang, untuk shift yang dibuka dalam rentang: jumlah shift, omzet live
 * dari transaksi shift tersebut, dan total selisih kas shift yang sudah tutup.
 */
export async function getShiftTotalsByBranch(filters: ReportFilters) {
  const shiftSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id})`;
  return db
    .select({
      branchId: shifts.branchId,
      branchName: branches.name,
      shiftCount: sql<number>`count(*)`.mapWith(Number),
      shiftSales: sql<number>`coalesce(sum(${shiftSales}), 0)`.mapWith(Number),
      cashDifference:
        sql<number>`coalesce(sum(${shifts.cashDifference}) filter (where ${shifts.status} = 'CLOSED'), 0)`.mapWith(Number),
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(...shiftFilterClauses(filters)))
    .groupBy(shifts.branchId, branches.name);
}

/** Ringkasan shift dalam rentang: jumlah per status dan total selisih kas. */
export async function getReportShiftStats(filters: ReportFilters) {
  const [row] = await db
    .select({
      totalShifts: sql<number>`count(*)`.mapWith(Number),
      closedShifts:
        sql<number>`count(*) filter (where ${shifts.status} = 'CLOSED')`.mapWith(Number),
      cashVariance:
        sql<number>`coalesce(sum(${shifts.cashDifference}) filter (where ${shifts.status} = 'CLOSED'), 0)`.mapWith(Number),
    })
    .from(shifts)
    .where(and(...shiftFilterClauses(filters)));
  return {
    totalShifts: row?.totalShifts ?? 0,
    closedShifts: row?.closedShifts ?? 0,
    activeShifts: (row?.totalShifts ?? 0) - (row?.closedShifts ?? 0),
    cashVariance: row?.cashVariance ?? 0,
  };
}

/**
 * Shift yang dibuka dalam rentang filter (terbaru dulu), dengan snapshot total
 * saat tutup. Isi `limit` bila hanya butuh beberapa baris teratas.
 */
export async function getReportShifts(filters: ReportFilters, limit?: number) {
  const query = db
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
      totalExpenses: shiftExpenseTotal.mapWith(Number),
      staffName: users.name,
      branchName: branches.name,
    })
    .from(shifts)
    .innerJoin(users, eq(users.id, shifts.staffId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(...shiftFilterClauses(filters)))
    .orderBy(desc(shifts.openedAt));
  return limit === undefined ? query : query.limit(limit);
}

/** Omzet & jumlah transaksi live per shift, dihitung dari tabel transaksi. */
export async function getShiftSalesAggregates(shiftIds: string[]) {
  if (shiftIds.length === 0) return [];
  return db
    .select({
      shiftId: transactions.shiftId,
      totalSales:
        sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
      totalTransactions: sql<number>`count(*)`.mapWith(Number),
    })
    .from(transactions)
    .where(inArray(transactions.shiftId, shiftIds))
    .groupBy(transactions.shiftId);
}

export const REPORT_SHIFT_SORT_KEYS = [
  "openedAt",
  "staffName",
  "branchName",
  "totalSales",
  "totalExpenses",
  "netSales",
  "cashDifference",
] as const;
export type ReportShiftSortKey = (typeof REPORT_SHIFT_SORT_KEYS)[number];

/** Filter tambahan riwayat shift: status dan hanya shift yang ada selisih kas. */
export type ReportShiftListFilter = {
  status?: "OPEN" | "CLOSED";
  /** Hanya shift selesai dengan selisih kas tidak nol. */
  varianceOnly?: boolean;
};

/**
 * Daftar shift untuk halaman detail laporan, dengan sorting, pencarian
 * (nama staff/cabang), dan pagination di database. Omzet dan jumlah transaksi
 * dihitung langsung dari tabel transaksi agar shift aktif ikut akurat.
 */
export async function listReportShifts(
  filters: ReportFilters & ReportShiftListFilter,
  table: TableQuery<ReportShiftSortKey>,
) {
  const clauses = shiftFilterClauses(filters);
  if (filters.status) clauses.push(eq(shifts.status, filters.status));
  if (filters.varianceOnly) {
    clauses.push(
      eq(shifts.status, "CLOSED"),
      sql`coalesce(${shifts.cashDifference}, 0) <> 0`,
    );
  }
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(ilike(users.name, pattern), ilike(branches.name, pattern)) as SQL,
    );
  }
  const where = and(...clauses);

  const totalSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id})`;
  const totalTransactions = sql<number>`(select count(*) from ${transactions} where ${transactions.shiftId} = ${shifts.id})`;
  const netSales = sql<number>`(${totalSales} - ${shiftExpenseTotal})`;

  const sortExpressions: Record<ReportShiftSortKey, SQL | AnyPgColumn> = {
    openedAt: shifts.openedAt,
    staffName: sql`lower(${users.name})`,
    branchName: sql`lower(${branches.name})`,
    totalSales,
    totalExpenses: shiftExpenseTotal,
    netSales,
    cashDifference: shifts.cashDifference,
  };
  const order = orderSql(sortExpressions[table.sort ?? "openedAt"], table.dir);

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
        totalExpenses: shiftExpenseTotal.mapWith(Number),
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
    getAllBranchOptions(),
    getStaffOptions(),
  ]);
  return { branchOptions, staffOptions };
}

export const REPORT_EXPENSE_SORT_KEYS = ["createdAt", "amount"] as const;
export type ReportExpenseSortKey = (typeof REPORT_EXPENSE_SORT_KEYS)[number];

/**
 * Pengeluaran dalam rentang filter (berdasarkan waktu pencatatan) dengan
 * pencarian keterangan/staff/cabang, sorting, dan pagination di database.
 */
export async function listReportExpenses(
  filters: ReportFilters,
  table: TableQuery<ReportExpenseSortKey>,
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
  ];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(
        ilike(shiftExpenses.description, pattern),
        ilike(users.name, pattern),
        ilike(branches.name, pattern),
      ) as SQL,
    );
  }
  const where = and(...clauses);
  const sortExpressions: Record<ReportExpenseSortKey, AnyPgColumn> = {
    createdAt: shiftExpenses.createdAt,
    amount: shiftExpenses.amount,
  };

  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: shiftExpenses.id,
        shiftId: shiftExpenses.shiftId,
        description: shiftExpenses.description,
        amount: shiftExpenses.amount,
        createdAt: shiftExpenses.createdAt,
        branchName: branches.name,
        staffName: users.name,
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(users, eq(users.id, shifts.staffId))
      .where(where)
      .orderBy(
        orderSql(sortExpressions[table.sort ?? "createdAt"], table.dir),
        desc(shiftExpenses.id),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount:
          sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(users, eq(users.id, shifts.staffId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
  };
}

export const PAYMENT_METHODS = ["CASH", "QRIS"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const REPORT_TRANSACTION_SORT_KEYS = [
  "createdAt",
  "invoiceNumber",
  "total",
] as const;
export type ReportTransactionSortKey =
  (typeof REPORT_TRANSACTION_SORT_KEYS)[number];

/**
 * Transaksi dalam rentang filter dengan pencarian invoice/staff/cabang,
 * filter metode bayar, sorting, dan pagination di database.
 */
export async function listReportTransactions(
  filters: ReportFilters & { paymentMethod?: PaymentMethod },
  table: TableQuery<ReportTransactionSortKey>,
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [];
  const base = transactionConditions({
    from,
    to,
    branchId: filters.branchId,
    staffId: filters.staffId,
  });
  if (base) clauses.push(base);
  if (filters.paymentMethod) {
    clauses.push(eq(transactions.paymentMethod, filters.paymentMethod));
  }
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(
        ilike(transactions.invoiceNumber, pattern),
        ilike(users.name, pattern),
        ilike(branches.name, pattern),
      ) as SQL,
    );
  }
  const where = and(...clauses);
  const itemCount = sql<number>`(select coalesce(sum(${transactionItems.quantity}), 0) from ${transactionItems} where ${transactionItems.transactionId} = ${transactions.id})`;
  const sortExpressions: Record<ReportTransactionSortKey, AnyPgColumn> = {
    createdAt: transactions.createdAt,
    invoiceNumber: transactions.invoiceNumber,
    total: transactions.total,
  };

  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: transactions.id,
        shiftId: transactions.shiftId,
        invoiceNumber: transactions.invoiceNumber,
        paymentMethod: transactions.paymentMethod,
        total: transactions.total,
        note: transactions.note,
        createdAt: transactions.createdAt,
        itemCount: itemCount.mapWith(Number),
        staffName: users.name,
        branchName: branches.name,
      })
      .from(transactions)
      .innerJoin(users, eq(users.id, transactions.staffId))
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .where(where)
      .orderBy(
        orderSql(sortExpressions[table.sort ?? "createdAt"], table.dir),
        desc(transactions.id),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount:
          sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
      })
      .from(transactions)
      .innerJoin(users, eq(users.id, transactions.staffId))
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
  };
}

/**
 * Penjualan per produk dalam rentang filter, dikelompokkan per ID produk dan
 * memakai nama/kategori terbaru (cadangan: snapshot bila produk dihapus).
 * Jumlah produk kecil, jadi semua baris diambil; sorting & pagination di memori.
 */
export async function getReportProducts(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  return db
    .select({
      productKey: soldProductKey,
      productName: soldProductName,
      category: sql<string>`coalesce(max(${products.category}), max(${shiftStock.category}))`,
      quantity:
        sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(Number),
      revenue:
        sql<number>`coalesce(sum(${transactionItems.subtotal}), 0)`.mapWith(Number),
      transactionCount:
        sql<number>`count(distinct ${transactions.id})`.mapWith(Number),
    })
    .from(transactionItems)
    .innerJoin(transactions, eq(transactions.id, transactionItems.transactionId))
    .innerJoin(shiftStock, eq(shiftStock.id, transactionItems.shiftStockId))
    .leftJoin(products, eq(products.id, transactionItems.productId))
    .where(
      transactionConditions({
        from,
        to,
        branchId: filters.branchId,
        staffId: filters.staffId,
      }),
    )
    .groupBy(soldProductKey)
    .orderBy(desc(sql`sum(${transactionItems.quantity})`));
}
