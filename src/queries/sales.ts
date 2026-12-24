import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  products,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import {
  branchUnitCondition,
  countedTransaction,
  likePattern,
  missingQrisReference,
  nonCashPortion,
  salesSumColumns,
  transactionConditions,
  type DateFilter,
  type SalesMetrics,
  type TableQuery,
} from "./shared";

export async function getSalesMetrics(filters: DateFilter): Promise<SalesMetrics> {
  const condition = transactionConditions(filters);
  const [[sales], totalItemsSold] = await Promise.all([
    db.select(salesSumColumns).from(transactions).where(condition),
    getItemsSold(filters),
  ]);

  return {
    totalSales: sales?.totalSales ?? 0,
    totalCashSales: sales?.totalCashSales ?? 0,
    totalQrisSales: sales?.totalQrisSales ?? 0,
    totalTransactions: sales?.totalTransactions ?? 0,
    totalItemsSold,
  };
}

/** Jumlah item terjual dalam rentang filter. */
export async function getItemsSold(filters: DateFilter): Promise<number> {
  const [row] = await db
    .select({
      total:
        sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
          Number,
        ),
    })
    .from(transactionItems)
    .innerJoin(
      transactions,
      eq(transactions.id, transactionItems.transactionId),
    )
    .where(transactionConditions(filters));
  return row?.total ?? 0;
}

/** Jumlahkan deret harian menjadi total, tanpa query tambahan. */
export function sumDailySeries(
  series: Awaited<ReturnType<typeof getDailySeries>>,
): Omit<SalesMetrics, "totalItemsSold"> {
  return {
    totalSales: series.reduce((sum, day) => sum + day.total, 0),
    totalCashSales: series.reduce((sum, day) => sum + day.cash, 0),
    totalQrisSales: series.reduce((sum, day) => sum + day.qris, 0),
    totalTransactions: series.reduce((sum, day) => sum + day.count, 0),
  };
}

/**
 * Omzet, rincian tunai/QRIS, dan jumlah transaksi per hari (zona Jakarta).
 * Hari tanpa transaksi tidak muncul; lengkapi dengan `fillDailySeries`.
 */
export async function getDailySeries(filters: DateFilter) {
  const condition = transactionConditions(filters);
  const day = sql<string>`to_char(timezone('Asia/Jakarta', ${transactions.createdAt})::date, 'YYYY-MM-DD')`;
  return db
    .select({
      date: day,
      total: salesSumColumns.totalSales,
      cash: salesSumColumns.totalCashSales,
      qris: salesSumColumns.totalQrisSales,
      count: salesSumColumns.totalTransactions,
    })
    .from(transactions)
    .where(condition)
    .groupBy(day)
    .orderBy(day);
}

/**
 * Kunci pengelompokan item terjual: ID produk, atau nama snapshot (huruf kecil)
 * bila produknya sudah dihapus. Dengan begitu produk yang diganti namanya
 * tetap satu baris.
 */
export const soldProductKey = sql<string>`coalesce(${transactionItems.productId}::text, 'nama:' || lower(${transactionItems.productName}))`;

/** Nama produk terbaru dari master produk, cadangannya nama snapshot. Pakai bersama `soldProductKey` + left join `products`. */
export const soldProductName = sql<string>`coalesce(max(${products.name}), max(${transactionItems.productName}))`;

export async function getTopProducts(filters: DateFilter, limit = 5) {
  const condition = transactionConditions(filters);
  return db
    .select({
      productKey: soldProductKey,
      productName: soldProductName,
      quantity: sql<number>`sum(${transactionItems.quantity})`.mapWith(Number),
      revenue: sql<number>`sum(${transactionItems.subtotal})`.mapWith(Number),
    })
    .from(transactionItems)
    .innerJoin(
      transactions,
      eq(transactions.id, transactionItems.transactionId),
    )
    .leftJoin(products, eq(products.id, transactionItems.productId))
    .where(condition)
    .groupBy(soldProductKey)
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
      splitCashAmount: transactions.splitCashAmount,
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
      splitCashAmount: transactions.splitCashAmount,
      cashReceived: transactions.cashReceived,
      changeAmount: transactions.changeAmount,
      qrisReference: transactions.qrisReference,
      qrisStatus: transactions.qrisStatus,
      note: transactions.note,
    })
    .from(transactions)
    .innerJoin(branches, eq(branches.id, transactions.branchId))
    .innerJoin(users, eq(users.id, transactions.staffId))
    .where(transactionConditions(filters))
    .orderBy(desc(transactions.createdAt))
    .limit(limit);
}

/**
 * Satu transaksi lengkap untuk halaman detail admin: item, pembayaran,
 * staff, cabang, dan ringkasan shift asalnya. `null` bila tidak ada.
 */
export async function getTransactionDetail(id: string) {
  const qrisReviewer = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${transactions.qrisReviewedById})`;
  const paymentMethodChangedBy = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${transactions.paymentMethodChangedById})`;
  const [row] = await db
    .select({
      id: transactions.id,
      invoiceNumber: transactions.invoiceNumber,
      paymentMethod: transactions.paymentMethod,
      originalPaymentMethod: transactions.originalPaymentMethod,
      paymentMethodChangedAt: transactions.paymentMethodChangedAt,
      paymentMethodChangeReason: transactions.paymentMethodChangeReason,
      paymentMethodChangeCount: transactions.paymentMethodChangeCount,
      paymentMethodChangedByName: paymentMethodChangedBy,
      paymentMethodChangedFrom: transactions.paymentMethodChangedFrom,
      paymentMethodName: transactions.paymentMethodName,
      paymentFeeAmount: transactions.paymentFeeAmount,
      total: transactions.total,
      splitCashAmount: transactions.splitCashAmount,
      cashReceived: transactions.cashReceived,
      changeAmount: transactions.changeAmount,
      qrisReference: transactions.qrisReference,
      qrisPhotoKey: transactions.qrisPhotoKey,
      qrisStatus: transactions.qrisStatus,
      qrisReviewNote: transactions.qrisReviewNote,
      qrisReviewedAt: transactions.qrisReviewedAt,
      qrisReopenedAt: transactions.qrisReopenedAt,
      qrisReopenCount: transactions.qrisReopenCount,
      qrisReopenReason: transactions.qrisReopenReason,
      qrisReviewerName: qrisReviewer,
      note: transactions.note,
      status: transactions.status,
      voidReason: transactions.voidReason,
      voidedAt: transactions.voidedAt,
      createdAt: transactions.createdAt,
      staffName: users.name,
      staffUsername: users.username,
      branchName: branches.name,
      shiftId: shifts.id,
      shiftStatus: shifts.status,
      shiftSettlementStatus: shifts.settlementStatus,
      shiftOpenedAt: shifts.openedAt,
      shiftClosedAt: shifts.closedAt,
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.staffId))
    .innerJoin(branches, eq(branches.id, transactions.branchId))
    .innerJoin(shifts, eq(shifts.id, transactions.shiftId))
    .where(eq(transactions.id, id))
    .limit(1);
  if (!row) return null;

  const [items, [position]] = await Promise.all([
    db
      .select({
        id: transactionItems.id,
        productName: transactionItems.productName,
        category: shiftStock.category,
        unitPrice: transactionItems.unitPrice,
        quantity: transactionItems.quantity,
        subtotal: transactionItems.subtotal,
      })
      .from(transactionItems)
      .innerJoin(shiftStock, eq(shiftStock.id, transactionItems.shiftStockId))
      .where(eq(transactionItems.transactionId, id))
      .orderBy(asc(shiftStock.sortOrder), asc(transactionItems.productName)),
    // Urutan transaksi ini di dalam shift-nya (ke-N dari M). Bandingkan di SQL:
    // Date JS hanya presisi milidetik, timestamp Postgres mikrodetik.
    db
      .select({
        index: sql<number>`count(*) filter (where ${transactions.createdAt} <= (select t.created_at from ${transactions} t where t.id = ${id}))`.mapWith(Number),
        count: sql<number>`count(*)`.mapWith(Number),
      })
      .from(transactions)
      .where(eq(transactions.shiftId, row.shiftId)),
  ]);

  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
    voidedAt: row.voidedAt?.toISOString() ?? null,
    qrisReviewedAt: row.qrisReviewedAt?.toISOString() ?? null,
    qrisReopenedAt: row.qrisReopenedAt?.toISOString() ?? null,
    paymentMethodChangedAt:
      row.paymentMethodChangedAt?.toISOString() ?? null,
    shiftOpenedAt: row.shiftOpenedAt.toISOString(),
    shiftClosedAt: row.shiftClosedAt?.toISOString() ?? null,
    items,
    itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
    shiftPosition: position ?? { index: 1, count: 1 },
  };
}

/**
 * Omzet dan jumlah transaksi per jam (0–23) dan per hari dalam seminggu
 * (ISO: 1 = Senin … 7 = Minggu), zona Asia/Jakarta. Jam/hari tanpa transaksi
 * tidak muncul.
 */
export async function getSalesPatterns(filters: DateFilter) {
  const condition = transactionConditions(filters);
  const local = sql`(${transactions.createdAt} at time zone 'Asia/Jakarta')`;
  const hour = sql<number>`extract(hour from ${local})::int`;
  const weekday = sql<number>`extract(isodow from ${local})::int`;
  const [byHour, byWeekday] = await Promise.all([
    db
      .select({
        hour: hour.mapWith(Number),
        total: salesSumColumns.totalSales,
        count: salesSumColumns.totalTransactions,
      })
      .from(transactions)
      .where(condition)
      .groupBy(hour),
    db
      .select({
        weekday: weekday.mapWith(Number),
        total: salesSumColumns.totalSales,
        count: salesSumColumns.totalTransactions,
      })
      .from(transactions)
      .where(condition)
      .groupBy(weekday),
  ]);
  return { byHour, byWeekday };
}

/** Jumlah transaksi QRIS yang masih menunggu rekonsiliasi (untuk dashboard admin). */
export async function countPendingQris(businessUnitId?: string) {
  const clauses = [
    countedTransaction,
    eq(transactions.paymentMethod, "QRIS"),
    eq(transactions.qrisStatus, "PENDING"),
  ];
  if (businessUnitId) {
    clauses.push(branchUnitCondition(transactions.branchId, businessUnitId));
  }
  const [row] = await db
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      amount: sql<number>`coalesce(sum(${nonCashPortion}), 0)`.mapWith(Number),
      missingRefCount:
        sql<number>`count(*) filter (where ${missingQrisReference})`.mapWith(Number),
    })
    .from(transactions)
    .where(and(...clauses));
  return {
    count: row?.count ?? 0,
    amount: row?.amount ?? 0,
    missingRefCount: row?.missingRefCount ?? 0,
  };
}

export const QRIS_APPROVAL_SORT_KEYS = ["createdAt", "total"] as const;
export type QrisApprovalSortKey = (typeof QRIS_APPROVAL_SORT_KEYS)[number];

/**
 * Antrian rekonsiliasi QRIS (semua periode) untuk halaman *Persetujuan › QRIS*.
 * Default urut terlama dulu saat PENDING, terbaru dulu untuk riwayat.
 */
export async function listQrisApprovals(
  status: "PENDING" | "VERIFIED" | "DISPUTED",
  options: { missingRefOnly?: boolean; businessUnitId?: string },
  table: TableQuery<QrisApprovalSortKey>,
) {
  const reviewer = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${transactions.qrisReviewedById})`;
  const clauses: SQL[] = [
    countedTransaction,
    eq(transactions.paymentMethod, "QRIS"),
    eq(transactions.qrisStatus, status),
  ];
  if (options.missingRefOnly) clauses.push(missingQrisReference);
  if (options.businessUnitId) {
    clauses.push(
      branchUnitCondition(transactions.branchId, options.businessUnitId),
    );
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
  const sortColumn =
    table.sort === "total" ? nonCashPortion : transactions.createdAt;

  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: transactions.id,
        shiftId: transactions.shiftId,
        invoiceNumber: transactions.invoiceNumber,
        paymentMethodName: transactions.paymentMethodName,
        paymentFeeAmount: transactions.paymentFeeAmount,
        total: transactions.total,
        splitCashAmount: transactions.splitCashAmount,
        /** Uang yang harus ada di mutasi rekening. */
        nonCashAmount: nonCashPortion.mapWith(Number),
        qrisReference: transactions.qrisReference,
        qrisPhotoKey: transactions.qrisPhotoKey,
        qrisStatus: transactions.qrisStatus,
        qrisReviewNote: transactions.qrisReviewNote,
        qrisReviewedAt: transactions.qrisReviewedAt,
        qrisReopenedAt: transactions.qrisReopenedAt,
        qrisReopenCount: transactions.qrisReopenCount,
        qrisReopenReason: transactions.qrisReopenReason,
        originalPaymentMethod: transactions.originalPaymentMethod,
        paymentMethodChangedAt: transactions.paymentMethodChangedAt,
        paymentMethodChangeReason: transactions.paymentMethodChangeReason,
        paymentMethodChangeCount: transactions.paymentMethodChangeCount,
        paymentMethodChangedFrom: transactions.paymentMethodChangedFrom,
        reviewerName: reviewer,
        createdAt: transactions.createdAt,
        shiftStatus: shifts.status,
        settlementStatus: shifts.settlementStatus,
        staffName: users.name,
        branchName: branches.name,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
      })
      .from(transactions)
      .innerJoin(shifts, eq(shifts.id, transactions.shiftId))
      .innerJoin(users, eq(users.id, transactions.staffId))
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(where)
      .orderBy(
        table.dir === "asc" ? asc(sortColumn) : desc(sortColumn),
        desc(transactions.id),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount: sql<number>`coalesce(sum(${nonCashPortion}), 0)`.mapWith(Number),
        missingRefCount:
          sql<number>`count(*) filter (where ${missingQrisReference})`.mapWith(Number),
      })
      .from(transactions)
      .innerJoin(shifts, eq(shifts.id, transactions.shiftId))
      .innerJoin(users, eq(users.id, transactions.staffId))
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      qrisReviewedAt: row.qrisReviewedAt?.toISOString() ?? null,
      qrisReopenedAt: row.qrisReopenedAt?.toISOString() ?? null,
      paymentMethodChangedAt:
        row.paymentMethodChangedAt?.toISOString() ?? null,
    })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
    missingRefCount: summary?.missingRefCount ?? 0,
  };
}
