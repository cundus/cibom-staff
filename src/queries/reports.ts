import {
  and,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  expenseCategories,
  products,
  shiftExpenses,
  shiftMembers,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import {
  NEAR_CLOSE_WINDOW_MINUTES,
  REPEAT_EXPENSE_SHIFT_THRESHOLD,
} from "@/lib/expense-rules";
import { jakartaRange } from "@/lib/format";
import { getAllBranchOptions } from "./branches";
import { soldProductKey, soldProductName } from "./sales";
import {
  approvedExpense,
  branchUnitCondition,
  cashPortion,
  cashToQrisChangeCount,
  countedExpense,
  countedTransaction,
  disputedQris,
  expenseCreatorId,
  likePattern,
  missingQrisReference,
  nonCashPortion,
  salesSumColumns,
  shiftHasMember,
  shiftStaffNames,
  transactionConditions,
  type ReportFilters,
  type TableQuery,
} from "./shared";
import { getStaffOptions } from "./users";
import { listActiveBusinessUnits } from "./business-units";

function shiftFilterClauses(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(shifts.openedAt, from),
    lte(shifts.openedAt, to),
    ne(shifts.status, "CANCELLED"),
  ];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  // Shift bersama muncul untuk setiap orang yang menjalankannya.
  if (filters.staffId) clauses.push(shiftHasMember(filters.staffId));
  if (filters.businessUnitId) {
    clauses.push(
      branchUnitCondition(shifts.branchId, filters.businessUnitId),
    );
  }
  return clauses;
}

function orderSql(expression: SQL | AnyPgColumn, dir: "asc" | "desc") {
  return dir === "asc"
    ? sql`${expression} asc nulls last`
    : sql`${expression} desc nulls last`;
}

/** Subquery total pengeluaran per shift (dipakai sebagai kolom), tanpa yang ditolak. */
const shiftExpenseTotal = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id} and ${countedExpense})`;

/** Subquery total pengeluaran yang sudah disetujui per shift. */
const shiftApprovedExpenseTotal = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id} and ${approvedExpense})`;

/**
 * Filter pengeluaran: waktu catat dalam rentang, plus cabang shift dan penginputnya.
 * Pengeluaran yang ditolak tidak ikut kecuali `includeRejected` (untuk daftar).
 */
function expenseFilterClauses(
  filters: ReportFilters,
  options: { includeRejected?: boolean } = {},
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [
    gte(shiftExpenses.createdAt, from),
    lte(shiftExpenses.createdAt, to),
  ];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) {
    clauses.push(eq(expenseCreatorId, filters.staffId));
  }
  if (filters.businessUnitId) {
    clauses.push(
      branchUnitCondition(shifts.branchId, filters.businessUnitId),
    );
  }
  if (!options.includeRejected) clauses.push(countedExpense);
  return clauses;
}

/**
 * Daftar pengeluaran terbaru, termasuk yang ditolak (lihat `status`). Isi
 * `limit` bila tidak butuh semua baris.
 */
export async function getReportExpenses(filters: ReportFilters, limit?: number) {
  const query = db
    .select({
      id: shiftExpenses.id,
      shiftId: shiftExpenses.shiftId,
      description: shiftExpenses.description,
      amount: shiftExpenses.amount,
      receiptPhotoKey: shiftExpenses.receiptPhotoKey,
      status: shiftExpenses.status,
      categoryName: expenseCategories.name,
      createdAt: shiftExpenses.createdAt,
      branchId: shifts.branchId,
      branchName: branches.name,
      staffName: users.name,
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, expenseCreatorId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
    .where(and(...expenseFilterClauses(filters, { includeRejected: true })))
    .orderBy(desc(shiftExpenses.createdAt));
  return limit === undefined ? query : query.limit(limit);
}

/**
 * Rekap pengeluaran per kategori (L11): total yang dihitung (tanpa ditolak),
 * dipisah disetujui/pending, plus nominal yang ditolak.
 */
export async function getExpenseTotalsByCategory(filters: ReportFilters) {
  const sumWhere = (condition: SQL) =>
    sql<number>`coalesce(sum(${shiftExpenses.amount}) filter (where ${condition}), 0)`.mapWith(Number);
  return db
    .select({
      categoryId: shiftExpenses.categoryId,
      categoryName: sql<string | null>`max(${expenseCategories.name})`,
      totalExpenses: sumWhere(countedExpense),
      approvedExpenses: sumWhere(approvedExpense),
      pendingExpenses: sumWhere(sql`${shiftExpenses.status} = 'PENDING'`),
      rejectedExpenses: sumWhere(sql`${shiftExpenses.status} = 'REJECTED'`),
      expenseCount:
        sql<number>`count(*) filter (where ${countedExpense})`.mapWith(Number),
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
    .where(and(...expenseFilterClauses(filters, { includeRejected: true })))
    .groupBy(shiftExpenses.categoryId);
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
  const clauses: SQL[] = [];
  if (filters.branchId) clauses.push(eq(branches.id, filters.branchId));
  else clauses.push(eq(branches.isActive, true));
  if (filters.businessUnitId) {
    clauses.push(eq(branches.businessUnitId, filters.businessUnitId));
  }
  return db
    .select({ branchId: branches.id, branchName: branches.name })
    .from(branches)
    .where(and(...clauses))
    .orderBy(branches.name);
}

/**
 * Per cabang, untuk shift yang dibuka dalam rentang: jumlah shift, omzet live
 * dari transaksi shift tersebut, dan total selisih kas shift yang sudah tutup.
 */
export async function getShiftTotalsByBranch(filters: ReportFilters) {
  const shiftSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction}${filters.staffId ? sql` and ${transactions.staffId} = ${filters.staffId}` : sql``})`;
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
      reopenCount: shifts.reopenCount,
      staffName: shiftStaffNames,
      branchName: branches.name,
    })
    .from(shifts)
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
    .where(and(inArray(transactions.shiftId, shiftIds), countedTransaction))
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
      or(
        ilike(shiftStaffNames, pattern),
        ilike(branches.name, pattern),
      ) as SQL,
    );
  }
  const where = and(...clauses);

  const totalSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})`;
  const totalTransactions = sql<number>`(select count(*) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})`;
  const netSales = sql<number>`(${totalSales} - ${shiftExpenseTotal})`;

  const sortExpressions: Record<ReportShiftSortKey, SQL | AnyPgColumn> = {
    openedAt: shifts.openedAt,
    staffName: sql`lower(${shiftStaffNames})`,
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
        reopenCount: shifts.reopenCount,
        settlementReopenCount: shifts.settlementReopenCount,
        isFallbackAllocation: shifts.isFallbackAllocation,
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
        cashToQrisChangeCount: cashToQrisChangeCount.mapWith(Number),
        totalSales: totalSales.mapWith(Number),
        totalTransactions: totalTransactions.mapWith(Number),
        totalExpenses: shiftExpenseTotal.mapWith(Number),
        netSales: netSales.mapWith(Number),
        staffName: shiftStaffNames,
        branchName: branches.name,
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where)
      .orderBy(order, desc(shifts.id))
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(shifts)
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
  const [branchOptions, staffOptions, businessUnitOptions] = await Promise.all([
    getAllBranchOptions(),
    getStaffOptions(),
    listActiveBusinessUnits(),
  ]);
  return { branchOptions, staffOptions, businessUnitOptions };
}

export const REPORT_EXPENSE_SORT_KEYS = ["createdAt", "amount"] as const;
export type ReportExpenseSortKey = (typeof REPORT_EXPENSE_SORT_KEYS)[number];

export const EXPENSE_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

/** Filter tambahan daftar pengeluaran. `categoryId: null` = tanpa kategori. */
export type ReportExpenseListFilter = {
  status?: ExpenseStatus;
  categoryId?: string | null;
  flaggedOnly?: boolean;
};

/**
 * Pengeluaran dalam rentang filter (berdasarkan waktu pencatatan) dengan
 * pencarian keterangan/kategori/staff/cabang, filter status, kategori, dan
 * anomali (di atas batas, berulang, atau menjelang tutup shift — L16),
 * sorting, dan pagination di database. `totalAmount` tidak menghitung yang
 * ditolak.
 */
export async function listReportExpenses(
  filters: ReportFilters & ReportExpenseListFilter,
  table: TableQuery<ReportExpenseSortKey>,
) {
  const shiftExpenseCount = sql<number>`(select count(*) from ${shiftExpenses} se2 where se2.shift_id = ${shiftExpenses.shiftId} and se2.status <> 'REJECTED')`;
  const nearCloseExpr = sql`${shifts.closedAt} is not null and ${shifts.closedAt} >= ${shiftExpenses.createdAt} and ${shifts.closedAt} - ${shiftExpenses.createdAt} <= interval '${sql.raw(String(NEAR_CLOSE_WINDOW_MINUTES))} minutes'`;

  const clauses = expenseFilterClauses(filters, { includeRejected: true });
  if (filters.status) clauses.push(eq(shiftExpenses.status, filters.status));
  if (filters.categoryId !== undefined) {
    clauses.push(
      filters.categoryId === null
        ? sql`${shiftExpenses.categoryId} is null`
        : eq(shiftExpenses.categoryId, filters.categoryId),
    );
  }
  if (filters.flaggedOnly) {
    clauses.push(
      or(
        eq(shiftExpenses.isAboveLimit, true),
        sql`${shiftExpenseCount} >= ${REPEAT_EXPENSE_SHIFT_THRESHOLD}`,
        nearCloseExpr,
      ) as SQL,
    );
  }
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(
        ilike(shiftExpenses.description, pattern),
        ilike(shiftExpenses.limitReason, pattern),
        ilike(expenseCategories.name, pattern),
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
        receiptPhotoKey: shiftExpenses.receiptPhotoKey,
        isAboveLimit: shiftExpenses.isAboveLimit,
        limitReason: shiftExpenses.limitReason,
        status: shiftExpenses.status,
        reviewNote: shiftExpenses.reviewNote,
        cancelReason: shiftExpenses.cancelReason,
        reviewReopenCount: shiftExpenses.reviewReopenCount,
        reviewReopenReason: shiftExpenses.reviewReopenReason,
        categoryName: expenseCategories.name,
        createdAt: shiftExpenses.createdAt,
        shiftClosedAt: shifts.closedAt,
        shiftExpenseCount: shiftExpenseCount.mapWith(Number),
        branchName: branches.name,
        staffName: users.name,
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(users, eq(users.id, expenseCreatorId))
      .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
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
          sql<number>`coalesce(sum(${shiftExpenses.amount}) filter (where ${countedExpense}), 0)`.mapWith(Number),
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(users, eq(users.id, expenseCreatorId))
      .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      shiftClosedAt: row.shiftClosedAt?.toISOString() ?? null,
    })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
  };
}

/**
 * Filter cara bayar di laporan. `CASH` dan `QRIS` ikut memuat transaksi
 * campur (karena sebagian uangnya memang di sana); `SPLIT` hanya campur.
 */
export const PAYMENT_METHODS = ["CASH", "QRIS", "SPLIT"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const QRIS_STATUSES = ["PENDING", "VERIFIED", "DISPUTED"] as const;
export type QrisStatus = (typeof QRIS_STATUSES)[number];

export type ReportTransactionListFilter = {
  paymentMethod?: PaymentMethod;
  qrisStatus?: QrisStatus;
  missingRefOnly?: boolean;
};

export const REPORT_TRANSACTION_SORT_KEYS = [
  "createdAt",
  "invoiceNumber",
  "total",
] as const;
export type ReportTransactionSortKey =
  (typeof REPORT_TRANSACTION_SORT_KEYS)[number];

/**
 * Transaksi dalam rentang filter dengan pencarian invoice/referensi/staff/cabang,
 * filter metode bayar & status rekonsiliasi QRIS, sorting, dan pagination di DB.
 */
export async function listReportTransactions(
  filters: ReportFilters & ReportTransactionListFilter,
  table: TableQuery<ReportTransactionSortKey>,
) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [];
  const base = transactionConditions({
    from,
    to,
    branchId: filters.branchId,
    staffId: filters.staffId,
    businessUnitId: filters.businessUnitId,
  });
  if (base) clauses.push(base);
  if (filters.paymentMethod === "SPLIT") {
    clauses.push(gt(transactions.splitCashAmount, 0));
  } else if (filters.paymentMethod === "CASH") {
    clauses.push(sql`${cashPortion} > 0`);
  } else if (filters.paymentMethod === "QRIS") {
    clauses.push(eq(transactions.paymentMethod, "QRIS"));
  }
  if (filters.qrisStatus) {
    clauses.push(
      eq(transactions.paymentMethod, "QRIS"),
      eq(transactions.qrisStatus, filters.qrisStatus),
    );
  }
  if (filters.missingRefOnly) {
    clauses.push(missingQrisReference);
  }
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(
        ilike(transactions.invoiceNumber, pattern),
        ilike(transactions.qrisReference, pattern),
        ilike(users.name, pattern),
        ilike(branches.name, pattern),
      ) as SQL,
    );
  }
  const where = and(...clauses);
  const itemCount = sql<number>`(select coalesce(sum(${transactionItems.quantity}), 0) from ${transactionItems} where ${transactionItems.transactionId} = ${transactions.id})`;
  // Nominal yang sesuai filter: bagian tunai, bagian non-tunai, atau total,
  // supaya jumlah daftar selalu sama dengan kartu ringkasan Pembayaran.
  const amount =
    filters.paymentMethod === "CASH"
      ? cashPortion
      : filters.paymentMethod === "QRIS" ||
          filters.qrisStatus ||
          filters.missingRefOnly
        ? nonCashPortion
        : sql<number>`${transactions.total}`;
  const sortExpressions: Record<ReportTransactionSortKey, SQL | AnyPgColumn> = {
    createdAt: transactions.createdAt,
    invoiceNumber: transactions.invoiceNumber,
    total: amount,
  };

  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: transactions.id,
        shiftId: transactions.shiftId,
        invoiceNumber: transactions.invoiceNumber,
        paymentMethod: transactions.paymentMethod,
        originalPaymentMethod: transactions.originalPaymentMethod,
        paymentMethodChangedAt: transactions.paymentMethodChangedAt,
        paymentMethodChangeReason: transactions.paymentMethodChangeReason,
        paymentMethodChangeCount: transactions.paymentMethodChangeCount,
        paymentMethodChangedFrom: transactions.paymentMethodChangedFrom,
        paymentMethodName: transactions.paymentMethodName,
        splitCashAmount: transactions.splitCashAmount,
        amount: amount.mapWith(Number),
        qrisReference: transactions.qrisReference,
        qrisPhotoKey: transactions.qrisPhotoKey,
        qrisStatus: transactions.qrisStatus,
        qrisReviewNote: transactions.qrisReviewNote,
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
        amount: sql<number>`coalesce(sum(${amount}), 0)`.mapWith(Number),
      })
      .from(transactions)
      .innerJoin(users, eq(users.id, transactions.staffId))
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      paymentMethodChangedAt:
        row.paymentMethodChangedAt?.toISOString() ?? null,
    })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
  };
}

/**
 * Ringkasan rekonsiliasi QRIS dalam rentang filter laporan (L12, AUDIT F03):
 * total per status (`PENDING`, `VERIFIED`, `DISPUTED`) serta berapa yang belum
 * memiliki nomor referensi.
 */
export async function getQrisReconciliationSummary(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const base = transactionConditions({
    from,
    to,
    branchId: filters.branchId,
    staffId: filters.staffId,
    businessUnitId: filters.businessUnitId,
  });
  const sumWhere = (condition: SQL) =>
    sql<number>`coalesce(sum(${nonCashPortion}) filter (where ${condition}), 0)`.mapWith(Number);
  const countWhere = (condition: SQL) =>
    sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

  const [row] = await db
    .select({
      totalCount: sql<number>`count(*)`.mapWith(Number),
      totalAmount: sql<number>`coalesce(sum(${nonCashPortion}), 0)`.mapWith(Number),
      verifiedCount: countWhere(sql`${transactions.qrisStatus} = 'VERIFIED'`),
      verifiedAmount: sumWhere(sql`${transactions.qrisStatus} = 'VERIFIED'`),
      pendingCount: countWhere(sql`${transactions.qrisStatus} = 'PENDING'`),
      pendingAmount: sumWhere(sql`${transactions.qrisStatus} = 'PENDING'`),
      disputedCount: countWhere(sql`${transactions.qrisStatus} = 'DISPUTED'`),
      disputedAmount: sumWhere(sql`${transactions.qrisStatus} = 'DISPUTED'`),
      missingRefCount: countWhere(missingQrisReference),
      missingRefAmount: sumWhere(missingQrisReference),
    })
    .from(transactions)
    .where(and(base, eq(transactions.paymentMethod, "QRIS")));

  return {
    totalCount: row?.totalCount ?? 0,
    totalAmount: row?.totalAmount ?? 0,
    verifiedCount: row?.verifiedCount ?? 0,
    verifiedAmount: row?.verifiedAmount ?? 0,
    pendingCount: row?.pendingCount ?? 0,
    pendingAmount: row?.pendingAmount ?? 0,
    disputedCount: row?.disputedCount ?? 0,
    disputedAmount: row?.disputedAmount ?? 0,
    missingRefCount: row?.missingRefCount ?? 0,
    missingRefAmount: row?.missingRefAmount ?? 0,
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
        businessUnitId: filters.businessUnitId,
      }),
    )
    .groupBy(soldProductKey)
    .orderBy(desc(sql`sum(${transactionItems.quantity})`));
}

/**
 * Stok per produk (opsional dipecah per cabang) untuk shift yang dibuka dalam
 * rentang filter. Sisa adalah sisa tercatat (stok awal − terjual), bukan hasil
 * hitung fisik. Shift aktif ikut dihitung dengan angka terjual saat ini.
 */
export async function getReportStock(
  filters: ReportFilters,
  options: { perBranch?: boolean } = {},
) {
  const productKey = sql<string>`coalesce(${shiftStock.productId}::text, 'nama:' || lower(${shiftStock.productName}))`;
  const totalStock = sql`(${shiftStock.openingStock} + ${shiftStock.restockedQty})`;
  const remaining = sql`(${totalStock} - ${shiftStock.soldQty})`;
  const countedPhysical = sql`${shifts.status} = 'CLOSED' and ${shiftStock.physicalStock} is not null`;
  const columns = {
    productKey,
    productName: sql<string>`coalesce(max(${products.name}), max(${shiftStock.productName}))`,
    category: sql<string>`coalesce(max(${products.category}), max(${shiftStock.category}))`,
    openingStock: sql<number>`coalesce(sum(${shiftStock.openingStock}), 0)`.mapWith(Number),
    restockedQty: sql<number>`coalesce(sum(${shiftStock.restockedQty}), 0)`.mapWith(Number),
    totalStock: sql<number>`coalesce(sum(${totalStock}), 0)`.mapWith(Number),
    soldQty: sql<number>`coalesce(sum(${shiftStock.soldQty}), 0)`.mapWith(Number),
    remaining: sql<number>`coalesce(sum(${remaining}), 0)`.mapWith(Number),
    remainingValue:
      sql<number>`coalesce(sum(${remaining} * ${shiftStock.unitPrice}), 0)`.mapWith(Number),
    countedShifts:
      sql<number>`count(distinct ${shiftStock.shiftId}) filter (where ${countedPhysical})`.mapWith(Number),
    physicalStock:
      sql<number>`coalesce(sum(${shiftStock.physicalStock}) filter (where ${countedPhysical}), 0)`.mapWith(Number),
    wasteQty:
      sql<number>`coalesce(sum(${shiftStock.wasteQty}) filter (where ${countedPhysical}), 0)`.mapWith(Number),
    stockDifference:
      sql<number>`coalesce(sum((${shiftStock.physicalStock} + ${shiftStock.wasteQty}) - ${remaining}) filter (where ${countedPhysical}), 0)`.mapWith(Number),
    stockDifferenceValue:
      sql<number>`coalesce(sum(((${shiftStock.physicalStock} + ${shiftStock.wasteQty}) - ${remaining}) * ${shiftStock.unitPrice}) filter (where ${countedPhysical}), 0)`.mapWith(Number),
    shiftCount: sql<number>`count(distinct ${shiftStock.shiftId})`.mapWith(Number),
    soldOutShifts:
      sql<number>`count(distinct ${shiftStock.shiftId}) filter (where ${shiftStock.soldQty} = ${totalStock})`.mapWith(Number),
    activeShifts:
      sql<number>`count(distinct ${shiftStock.shiftId}) filter (where ${shifts.status} = 'OPEN')`.mapWith(Number),
  };
  const base = db
    .select({
      ...columns,
      branchId: options.perBranch ? shifts.branchId : sql<string | null>`null`,
      branchName: options.perBranch
        ? sql<string | null>`max(${branches.name})`
        : sql<string | null>`null`,
    })
    .from(shiftStock)
    .innerJoin(shifts, eq(shifts.id, shiftStock.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .leftJoin(products, eq(products.id, shiftStock.productId))
    .where(and(...shiftFilterClauses(filters)));
  return options.perBranch
    ? base.groupBy(productKey, shifts.branchId)
    : base.groupBy(productKey);
}

/** Staff aktif (atau satu staff sesuai filter) sebagai dasar laporan kinerja. */
export async function getActiveReportStaff(filters: ReportFilters) {
  const clauses: SQL[] = [];
  if (filters.staffId) {
    clauses.push(eq(users.id, filters.staffId));
  } else {
    clauses.push(eq(users.role, "STAFF_PENJUALAN"), eq(users.isActive, true));
  }
  if (filters.businessUnitId) {
    clauses.push(
      sql`exists (
        select 1 from ${shifts}
        where ${shiftHasMember(users.id)}
          and ${branchUnitCondition(shifts.branchId, filters.businessUnitId)}
      )`,
    );
  }
  return db
    .select({ staffId: users.id, staffName: users.name })
    .from(users)
    .where(and(...clauses))
    .orderBy(users.name);
}

/** Omzet dan jumlah transaksi per staff, berdasarkan waktu transaksi. */
export async function getSalesByStaff(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  return db
    .select({
      staffId: transactions.staffId,
      staffName: users.name,
      totalSales:
        sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
      transactionCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.staffId))
    .where(
      transactionConditions({
        from,
        to,
        branchId: filters.branchId,
        staffId: filters.staffId,
        businessUnitId: filters.businessUnitId,
      }),
    )
    .groupBy(transactions.staffId, users.name);
}

/** Total dan jumlah pengeluaran per penginputnya, berdasarkan waktu catat. */
export async function getExpenseTotalsByStaff(filters: ReportFilters) {
  return db
    .select({
      staffId: users.id,
      staffName: users.name,
      totalExpenses:
        sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      expenseCount: sql<number>`count(*)`.mapWith(Number),
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .innerJoin(users, eq(users.id, expenseCreatorId))
    .where(and(...expenseFilterClauses(filters)))
    .groupBy(users.id);
}

/**
 * Per staff, untuk shift yang dibuka dalam rentang: jumlah shift yang diikuti,
 * omzet yang dijualnya sendiri di shift tersebut, serta selisih kas shift
 * selesai (kurang dan lebih dipisah). Selisih shift bersama ditanggung bersama,
 * jadi muncul penuh di setiap anggotanya dan `sharedCashDifference` memuat
 * bagian itu; jangan menjumlahkan selisih antar-staff.
 */
export async function getShiftTotalsByStaff(filters: ReportFilters) {
  const ownSales = sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.staffId} = ${shiftMembers.staffId} and ${countedTransaction})`;
  const closed = sql`${shifts.status} = 'CLOSED'`;
  const shared = sql`(select count(*) from shift_members others where others.shift_id = ${shifts.id}) > 1`;
  const clauses = shiftFilterClauses(filters);
  if (filters.staffId) clauses.push(eq(shiftMembers.staffId, filters.staffId));
  return db
    .select({
      staffId: shiftMembers.staffId,
      staffName: users.name,
      shiftCount: sql<number>`count(*)`.mapWith(Number),
      shiftSales: sql<number>`coalesce(sum(${ownSales}), 0)`.mapWith(Number),
      cashShortage:
        sql<number>`coalesce(sum(${shifts.cashDifference}) filter (where ${closed} and ${shifts.cashDifference} < 0), 0)`.mapWith(Number),
      cashOverage:
        sql<number>`coalesce(sum(${shifts.cashDifference}) filter (where ${closed} and ${shifts.cashDifference} > 0), 0)`.mapWith(Number),
      sharedCashDifference:
        sql<number>`coalesce(sum(${shifts.cashDifference}) filter (where ${closed} and ${shared}), 0)`.mapWith(Number),
      varianceShifts:
        sql<number>`count(*) filter (where ${closed} and coalesce(${shifts.cashDifference}, 0) <> 0)`.mapWith(Number),
      sharedVarianceShifts:
        sql<number>`count(*) filter (where ${closed} and ${shared} and coalesce(${shifts.cashDifference}, 0) <> 0)`.mapWith(Number),
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(users, eq(users.id, shiftMembers.staffId))
    .where(and(...clauses))
    .groupBy(shiftMembers.staffId, users.name);
}

/** Penjualan tunai live per shift (subquery kolom). */
const shiftCashSales = sql<number>`(select coalesce(sum(${cashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})`;

/** Penjualan QRIS yang masih menunggu rekonsiliasi per shift. */
const shiftPendingQrisSales = sql<number>`(select coalesce(sum(${nonCashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.paymentMethod} = 'QRIS' and ${transactions.qrisStatus} = 'PENDING' and ${countedTransaction})`;

/** Penjualan QRIS yang bermasalah/tidak masuk mutasi per shift. */
const shiftDisputedQrisSales = sql<number>`(select coalesce(sum(${nonCashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${disputedQris})`;

export const REPORT_CASH_SORT_KEYS = [
  "openedAt",
  "staffName",
  "branchName",
  "cashSales",
  "expectedCash",
  "closingCash",
  "cashDifference",
  "actualSettlement",
] as const;
export type ReportCashSortKey = (typeof REPORT_CASH_SORT_KEYS)[number];

/**
 * Rekonsiliasi kas per shift (dibuka dalam rentang): modal, penjualan tunai,
 * pengeluaran, kas dihitung, setoran aktual, dan selisih tersimpan. Kas
 * seharusnya dihitung pemanggil dengan `calculateExpectedCash`;
 * `storedExpectedCash` adalah nilai yang disimpan saat tutup shift.
 */
export async function listReportCash(
  filters: ReportFilters,
  table: TableQuery<ReportCashSortKey>,
) {
  const clauses = shiftFilterClauses(filters);
  if (table.q) {
    const pattern = likePattern(table.q);
    clauses.push(
      or(
        ilike(shiftStaffNames, pattern),
        ilike(branches.name, pattern),
      ) as SQL,
    );
  }
  const where = and(...clauses);
  const expected = sql`(${shifts.openingCash} + ${shiftCashSales} - ${shiftExpenseTotal})`;
  const sortExpressions: Record<ReportCashSortKey, SQL | AnyPgColumn> = {
    openedAt: shifts.openedAt,
    staffName: sql`lower(${shiftStaffNames})`,
    branchName: sql`lower(${branches.name})`,
    cashSales: shiftCashSales,
    expectedCash: expected,
    closingCash: shifts.closingCash,
    cashDifference: shifts.cashDifference,
    actualSettlement: shifts.actualSettlement,
  };

  const [rows, [{ count }]] = await Promise.all([
    db
      .select({
        id: shifts.id,
        status: shifts.status,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        openingCash: shifts.openingCash,
        cashSales: shiftCashSales.mapWith(Number),
        pendingQrisSales: shiftPendingQrisSales.mapWith(Number),
        disputedQrisSales: shiftDisputedQrisSales.mapWith(Number),
        totalExpenses: shiftExpenseTotal.mapWith(Number),
        approvedExpenses: shiftApprovedExpenseTotal.mapWith(Number),
        closingCash: shifts.closingCash,
        storedExpectedCash: shifts.expectedCash,
        cashDifference: shifts.cashDifference,
        actualSettlement: shifts.actualSettlement,
        settlementStatus: shifts.settlementStatus,
        settlementNote: shifts.settlementNote,
        settledAt: shifts.settledAt,
        settlementReceivedDate: shifts.settlementReceivedDate,
        reopenCount: shifts.reopenCount,
        settlementReopenCount: shifts.settlementReopenCount,
        staffName: shiftStaffNames,
        branchName: branches.name,
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where)
      .orderBy(orderSql(sortExpressions[table.sort ?? "openedAt"], table.dir), desc(shifts.id))
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      openedAt: row.openedAt.toISOString(),
      closedAt: row.closedAt?.toISOString() ?? null,
      settledAt: row.settledAt?.toISOString() ?? null,
      settlementReceivedDate:
        row.settlementReceivedDate?.toISOString() ?? null,
    })),
    total: count,
  };
}

/**
 * Ringkasan kas per tanggal buka shift (Asia/Jakarta) atau per cabang. Angka
 * kas hanya dari shift yang sudah ditutup agar modal + tunai − pengeluaran =
 * kas seharusnya; shift aktif hanya dihitung jumlahnya.
 */
export async function getCashSummary(
  filters: ReportFilters,
  groupBy: "day" | "branch",
) {
  const day = sql<string>`to_char(${shifts.openedAt} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  const base = db
    .select({
      day: day.as("day"),
      branchId: shifts.branchId,
      branchName: sql<string>`${branches.name}`.as("branch_name"),
      closed: sql<boolean>`${shifts.status} = 'CLOSED'`.as("closed"),
      openingCash: shifts.openingCash,
      cashSales: shiftCashSales.as("cash_sales"),
      pendingQrisSales: shiftPendingQrisSales.as("pending_qris_sales"),
      disputedQrisSales: shiftDisputedQrisSales.as("disputed_qris_sales"),
      totalExpenses: shiftExpenseTotal.as("total_expenses"),
      approvedExpenses: shiftApprovedExpenseTotal.as("approved_expenses"),
      closingCash: shifts.closingCash,
      cashDifference: shifts.cashDifference,
      actualSettlement: shifts.actualSettlement,
      settlementVerified:
        sql<boolean>`${shifts.settlementStatus} = 'VERIFIED'`.as("settlement_verified"),
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(...shiftFilterClauses(filters)))
    .as("c");

  const sumClosed = (column: SQL.Aliased | AnyPgColumn) =>
    sql<number>`coalesce(sum(${column}) filter (where ${base.closed}), 0)`.mapWith(Number);
  const key = groupBy === "day" ? base.day : base.branchId;

  return db
    .select({
      key: sql<string>`${key}`,
      label: sql<string>`max(${groupBy === "day" ? base.day : base.branchName})`,
      shiftCount: sql<number>`count(*)`.mapWith(Number),
      closedCount: sql<number>`count(*) filter (where ${base.closed})`.mapWith(Number),
      verifiedSettlementCount:
        sql<number>`count(*) filter (where ${base.closed} and ${base.settlementVerified})`.mapWith(Number),
      openingCash: sumClosed(base.openingCash),
      cashSales: sumClosed(base.cashSales),
      pendingQrisSales: sumClosed(base.pendingQrisSales),
      disputedQrisSales: sumClosed(base.disputedQrisSales),
      totalExpenses: sumClosed(base.totalExpenses),
      approvedExpenses: sumClosed(base.approvedExpenses),
      closingCash: sumClosed(base.closingCash),
      cashDifference: sumClosed(base.cashDifference),
      actualSettlement:
        sql<number>`coalesce(sum(${base.actualSettlement}) filter (where ${base.closed} and ${base.settlementVerified}), 0)`.mapWith(Number),
    })
    .from(base)
    .groupBy(key)
    .orderBy(key);
}

/** Kunci bulan (Asia/Jakarta, `YYYY-MM`) dari kolom timestamp. */
function monthKey(column: AnyPgColumn) {
  return sql<string>`to_char(${column} at time zone 'Asia/Jakarta', 'YYYY-MM')`;
}

/**
 * Agregat per bulan untuk rentang filter (biasanya dua tahun penuh): omzet,
 * tunai, QRIS, transaksi (waktu transaksi), pengeluaran (waktu catat), dan
 * jumlah shift (tanggal buka). Semua dihitung dengan `GROUP BY` di database.
 */
export async function getMonthlyTotals(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const salesMonth = monthKey(transactions.createdAt);
  const expenseMonth = monthKey(shiftExpenses.createdAt);
  const shiftMonth = monthKey(shifts.openedAt);

  const [sales, expenses, shiftCounts] = await Promise.all([
    db
      .select({
        month: salesMonth,
        totalSales: salesSumColumns.totalSales,
        cashSales: salesSumColumns.totalCashSales,
        qrisSales: salesSumColumns.totalQrisSales,
        transactionCount: salesSumColumns.totalTransactions,
      })
      .from(transactions)
      .where(
        transactionConditions({
          from,
          to,
          branchId: filters.branchId,
          staffId: filters.staffId,
          businessUnitId: filters.businessUnitId,
        }),
      )
      .groupBy(salesMonth),
    db
      .select({
        month: expenseMonth,
        totalExpenses:
          sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .where(and(...expenseFilterClauses(filters)))
      .groupBy(expenseMonth),
    db
      .select({
        month: shiftMonth,
        shiftCount: sql<number>`count(*)`.mapWith(Number),
      })
      .from(shifts)
      .where(and(...shiftFilterClauses(filters)))
      .groupBy(shiftMonth),
  ]);
  return { sales, expenses, shiftCounts };
}

/** Tahun transaksi paling awal (Asia/Jakarta), atau `null` bila belum ada. */
export async function getFirstTransactionYear() {
  const [row] = await db
    .select({
      year: sql<number | null>`extract(year from min(${transactions.createdAt}) at time zone 'Asia/Jakarta')::int`,
    })
    .from(transactions);
  return row?.year ?? null;
}
