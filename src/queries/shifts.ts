import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import {
  branches,
  branchJoinStaff,
  businessUnits,
  expenseCategories,
  shiftExpenses,
  shiftMembers,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
  users,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { calculateExpectedCash, shiftActivityKey } from "@/lib/shift-cash";
import { shiftTransactionPaging } from "@/lib/shift-transactions";
import { getStaffSchedule } from "./schedules";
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
  nonCashPortion,
  salesSumColumns,
  shiftHasActiveMember,
  shiftHasMember,
  shiftIncomplete,
  shiftHandoverUnconfirmed,
  shiftStaffNames,
  type SalesMetrics,
  type TableQuery,
} from "./shared";

export type ShiftTotals = SalesMetrics & {
  /** Pengeluaran yang tidak ditolak (PENDING + APPROVED). */
  totalExpenses: number;
  /** Bagian `totalExpenses` yang masih menunggu persetujuan admin. */
  pendingExpenses: number;
  /** Pengeluaran yang disetujui; dasar kewajiban setor final. */
  approvedExpenses: number;
  /** Bagian penjualan QRIS yang masih menunggu rekonsiliasi mutasi. */
  pendingQrisSales: number;
  /** Penjualan QRIS yang bermasalah/tidak masuk mutasi; menambah kewajiban setor final. */
  disputedQrisSales: number;
  expectedCash: number;
};

export type TransactionSummary = {
  id: string;
  /** Nama penjual. */
  staffName: string;
  invoiceNumber: string;
  paymentMethod: "CASH" | "QRIS";
  /** Nama metode non-tunai, mis. "QRIS" atau "Transfer BCA". */
  paymentMethodName: string | null;
  total: number;
  /** Bagian tunai bila bayar campur; 0 untuk transaksi biasa. */
  splitCashAmount: number;
  cashReceived: number;
  changeAmount: number;
  qrisReference: string | null;
  qrisPhotoKey: string | null;
  qrisStatus: "PENDING" | "VERIFIED" | "DISPUTED" | null;
  qrisReviewNote: string | null;
  originalPaymentMethod: "CASH" | "QRIS" | null;
  paymentMethodChangedAt: string | null;
  paymentMethodChangeReason: string | null;
  paymentMethodChangeCount: number;
  paymentMethodChangedFrom: "CASH" | "QRIS" | "SPLIT" | null;
  note: string | null;
  status: "COMPLETED" | "VOID";
  voidReason: string | null;
  voidedAt: string | null;
  createdAt: string;
  items: {
    productName: string;
    quantity: number;
    unitPrice: number;
    subtotal: number;
  }[];
};

/**
 * Agregat penjualan, item terjual, dan pengeluaran satu shift. `expectedCash`
 * selalu 0 di sini; pemanggil yang menghitungnya sesuai konteks shift.
 * Terima `tx` agar bisa dipakai di dalam transaksi (mis. saat tutup shift).
 */
export async function getShiftTotals(
  shiftId: string,
  executor: DbExecutor = db,
): Promise<ShiftTotals> {
  // Tiga agregat dalam satu query: masing-masing selalu tepat satu baris.
  const sales = executor
    .select({
      totalSales: salesSumColumns.totalSales.as("total_sales"),
      totalCashSales: salesSumColumns.totalCashSales.as("total_cash_sales"),
      totalQrisSales: salesSumColumns.totalQrisSales.as("total_qris_sales"),
      totalTransactions:
        salesSumColumns.totalTransactions.as("total_transactions"),
      pendingQrisSales:
        sql<number>`coalesce(sum(${nonCashPortion}) filter (where ${countedTransaction} and ${transactions.paymentMethod} = 'QRIS' and ${transactions.qrisStatus} = 'PENDING'), 0)`
          .mapWith(Number)
          .as("pending_qris_sales"),
      disputedQrisSales:
        sql<number>`coalesce(sum(${nonCashPortion}) filter (where ${disputedQris}), 0)`
          .mapWith(Number)
          .as("disputed_qris_sales"),
    })
    .from(transactions)
    .where(and(eq(transactions.shiftId, shiftId), countedTransaction))
    .as("sales");
  const items = executor
    .select({
      totalItemsSold:
        sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`
          .mapWith(Number)
          .as("total_items_sold"),
    })
    .from(transactionItems)
    .innerJoin(
      transactions,
      eq(transactions.id, transactionItems.transactionId),
    )
    .where(and(eq(transactions.shiftId, shiftId), countedTransaction))
    .as("items");
  const expenses = executor
    .select({
      totalExpenses:
        sql<number>`coalesce(sum(${shiftExpenses.amount}) filter (where ${countedExpense}), 0)`
          .mapWith(Number)
          .as("total_expenses"),
      approvedExpenses:
        sql<number>`coalesce(sum(${shiftExpenses.amount}) filter (where ${approvedExpense}), 0)`
          .mapWith(Number)
          .as("approved_expenses"),
    })
    .from(shiftExpenses)
    .where(eq(shiftExpenses.shiftId, shiftId))
    .as("expenses");

  const [row] = await executor
    .select({
      totalSales: sales.totalSales,
      totalCashSales: sales.totalCashSales,
      totalQrisSales: sales.totalQrisSales,
      totalTransactions: sales.totalTransactions,
      pendingQrisSales: sales.pendingQrisSales,
      disputedQrisSales: sales.disputedQrisSales,
      totalItemsSold: items.totalItemsSold,
      totalExpenses: expenses.totalExpenses,
      approvedExpenses: expenses.approvedExpenses,
    })
    .from(sales)
    .crossJoin(items)
    .crossJoin(expenses);

  return {
    ...row,
    pendingExpenses: row.totalExpenses - row.approvedExpenses,
    expectedCash: 0,
  };
}

async function getTransactionSummaries(
  shiftId: string,
  limit = 20,
  offset = 0,
): Promise<TransactionSummary[]> {
  const rows = await db
    .select({
      id: transactions.id,
      staffName: users.name,
      invoiceNumber: transactions.invoiceNumber,
      paymentMethod: transactions.paymentMethod,
      paymentMethodName: transactions.paymentMethodName,
      total: transactions.total,
      splitCashAmount: transactions.splitCashAmount,
      cashReceived: transactions.cashReceived,
      changeAmount: transactions.changeAmount,
      qrisReference: transactions.qrisReference,
      qrisPhotoKey: transactions.qrisPhotoKey,
      qrisStatus: transactions.qrisStatus,
      qrisReviewNote: transactions.qrisReviewNote,
      originalPaymentMethod: transactions.originalPaymentMethod,
      paymentMethodChangedAt: transactions.paymentMethodChangedAt,
      paymentMethodChangeReason: transactions.paymentMethodChangeReason,
      paymentMethodChangeCount: transactions.paymentMethodChangeCount,
      paymentMethodChangedFrom: transactions.paymentMethodChangedFrom,
      note: transactions.note,
      status: transactions.status,
      voidReason: transactions.voidReason,
      voidedAt: transactions.voidedAt,
      createdAt: transactions.createdAt,
    })
    .from(transactions)
    .innerJoin(users, eq(users.id, transactions.staffId))
    .where(eq(transactions.shiftId, shiftId))
    // `id` menjadi tie-breaker agar urutan stabil antar-halaman.
    .orderBy(desc(transactions.createdAt), desc(transactions.id))
    .limit(limit)
    .offset(offset);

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
    voidedAt: row.voidedAt?.toISOString() ?? null,
    paymentMethodChangedAt:
      row.paymentMethodChangedAt?.toISOString() ?? null,
    items: itemsByTransaction.get(row.id) ?? [],
  }));
}

/**
 * Total seluruh transaksi shift — termasuk yang sudah `VOID` — sesuai daftar
 * transaksi di detail shift. Agregat omzet tetap memakai `getShiftTotals`.
 */
async function getShiftTransactionCount(shiftId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(transactions)
    .where(eq(transactions.shiftId, shiftId));
  return row?.count ?? 0;
}

async function getShiftExpenses(shiftId: string) {
  const rows = await db
    .select({
      id: shiftExpenses.id,
      shiftId: shiftExpenses.shiftId,
      categoryId: shiftExpenses.categoryId,
      categoryName: expenseCategories.name,
      createdByName: users.name,
      description: shiftExpenses.description,
      amount: shiftExpenses.amount,
      receiptPhotoKey: shiftExpenses.receiptPhotoKey,
      isAboveLimit: shiftExpenses.isAboveLimit,
      limitReason: shiftExpenses.limitReason,
      status: shiftExpenses.status,
      reviewNote: shiftExpenses.reviewNote,
      reviewedAt: shiftExpenses.reviewedAt,
      cancelReason: shiftExpenses.cancelReason,
      reviewReopenCount: shiftExpenses.reviewReopenCount,
      reviewReopenReason: shiftExpenses.reviewReopenReason,
      createdAt: shiftExpenses.createdAt,
    })
    .from(shiftExpenses)
    .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
    .innerJoin(users, eq(users.id, expenseCreatorId))
    .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
    .where(eq(shiftExpenses.shiftId, shiftId))
    .orderBy(desc(shiftExpenses.createdAt));
  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    reviewedAt: row.reviewedAt?.toISOString() ?? null,
  }));
}

export type ShiftExpense = Awaited<ReturnType<typeof getShiftExpenses>>[number];

function getShiftStock(shiftId: string) {
  return db
    .select()
    .from(shiftStock)
    .where(eq(shiftStock.shiftId, shiftId))
    .orderBy(shiftStock.sortOrder);
}

/**
 * Orang yang menjalankan shift beserta penjualannya masing-masing. Jumlah
 * omzet semua anggota sama dengan omzet shift karena dihitung dari penjualnya.
 */
async function getShiftMembers(shiftId: string) {
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      isOpener: sql<boolean>`${shiftMembers.staffId} = ${shifts.staffId}`,
      isActive: shiftMembers.isActive,
      joinedAt: shiftMembers.joinedAt,
      leftAt: shiftMembers.leftAt,
      isTraining: shiftMembers.isTraining,
      totalSales: salesSumColumns.totalSales,
      totalCashSales: salesSumColumns.totalCashSales,
      totalQrisSales: salesSumColumns.totalQrisSales,
      totalTransactions: salesSumColumns.totalTransactions,
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(users, eq(users.id, shiftMembers.staffId))
    .leftJoin(
      transactions,
      and(
        eq(transactions.shiftId, shiftMembers.shiftId),
        eq(transactions.staffId, shiftMembers.staffId),
      ),
    )
    .where(eq(shiftMembers.shiftId, shiftId))
    .groupBy(
      users.id,
      shifts.staffId,
      shiftMembers.shiftId,
      shiftMembers.staffId,
    )
    .orderBy(
      desc(sql`${shiftMembers.staffId} = ${shifts.staffId}`),
      asc(shiftMembers.joinedAt),
    );
  return rows.map((row) => ({
    ...row,
    joinedAt: row.joinedAt.toISOString(),
    leftAt: row.leftAt?.toISOString() ?? null,
  }));
}

export type ShiftMember = Awaited<ReturnType<typeof getShiftMembers>>[number];

export type OpenShiftData = {
  id: string;
  status: "OPEN";
  openingCash: number;
  openedAt: string;
  branch: {
    id: string;
    name: string;
    address: string | null;
    businessUnitId: string;
    businessUnitName: string;
  };
  staff: { id: string; name: string };
  members: ShiftMember[];
  totals: ShiftTotals;
  expectedCash: number;
  /** Penanda isi shift; berubah bila ada catatan baru (lihat `closeShift`). */
  activityKey: string;
  stock: {
    id: string;
    productId: string | null;
    productName: string;
    category: string;
    unitPrice: number;
    openingStock: number;
    restockedQty: number;
    soldQty: number;
    wasteQty: number;
    totalStock: number;
    remaining: number;
  }[];
  recentTransactions: TransactionSummary[];
  expenses: ShiftExpense[];
};

/**
 * Data shift untuk layar kasir. Omzet dan kas berjalan boleh terlihat selama
 * jualan (keputusan pemilik 30 Des 2026); layar tutup shift tetap tanpa angka kas.
 */
export type CashierShift = Omit<
  OpenShiftData,
  "expectedCash" | "activityKey" | "totals"
> & {
  totals: Pick<
    ShiftTotals,
    "totalSales" | "totalCashSales" | "totalTransactions" | "totalItemsSold"
  >;
};

export function toCashierShift(shift: OpenShiftData): CashierShift {
  return {
    id: shift.id,
    status: shift.status,
    openingCash: shift.openingCash,
    openedAt: shift.openedAt,
    branch: shift.branch,
    staff: shift.staff,
    members: shift.members,
    totals: {
      totalSales: shift.totals.totalSales,
      totalCashSales: shift.totals.totalCashSales,
      totalTransactions: shift.totals.totalTransactions,
      totalItemsSold: shift.totals.totalItemsSold,
    },
    stock: shift.stock,
    recentTransactions: shift.recentTransactions,
    expenses: shift.expenses,
  };
}

/** Shift OPEN yang sedang dijaga staff ini; cukup untuk redirect. */
export async function getActiveShiftId(
  staffId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(shiftHasActiveMember(staffId), eq(shifts.status, "OPEN")))
    .limit(1);
  return row?.id ?? null;
}

/** Nama cabang shift yang sedang dijaga, untuk halaman riwayat. */
export async function getActiveShiftSummary(staffId: string) {
  const [row] = await db
    .select({
      branchName: branches.name,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(shiftHasActiveMember(staffId), eq(shifts.status, "OPEN")))
    .limit(1);
  return row ?? null;
}

/**
 * Penanda isi layar kasir dalam satu query ringan. Nilainya berubah bila ada
 * penjualan, koreksi bayar, pengeluaran, perubahan stok, anggota, atau kiriman
 * restock, sehingga layar kasir hanya memuat ulang bila memang ada perubahan.
 * `null` bila staff tidak lagi menjaga shift OPEN.
 */
export async function getActiveShiftVersion(
  staffId: string,
): Promise<string | null> {
  const [row] = await db
    .select({
      version: sql<string>`md5(concat_ws('|',
        ${shifts.id},
        ${shifts.openingCash},
        (select concat_ws(',',
            count(*),
            count(*) filter (where t.status = 'VOID'),
            count(*) filter (where t.qris_status = 'VERIFIED'),
            count(*) filter (where t.qris_status = 'DISPUTED'),
            sum(t.payment_method_change_count),
            sum(t.qris_reopen_count))
          from transactions t where t.shift_id = ${shifts.id}),
        (select string_agg(concat_ws(',', e.id, e.status, e.amount, e.review_note, e.review_reopen_count), ';' order by e.id)
          from shift_expenses e where e.shift_id = ${shifts.id}),
        (select string_agg(concat_ws(',', s.id, s.unit_price, s.opening_stock, s.restocked_qty, s.sold_qty, s.waste_qty), ';' order by s.id)
          from shift_stock s where s.shift_id = ${shifts.id}),
        (select string_agg(concat_ws(',', m.staff_id, m.is_active), ';' order by m.staff_id)
          from shift_members m where m.shift_id = ${shifts.id}),
        (select string_agg(a.id::text, ';' order by a.id)
          from stock_allocations a
          where a.shift_id = ${shifts.id} and a.type = 'RESTOCK' and a.status = 'PENDING')
      ))`,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(shiftHasActiveMember(staffId), eq(shifts.status, "OPEN")))
    .limit(1);
  return row?.version ?? null;
}

export async function getActiveShift(
  staffId: string,
): Promise<OpenShiftData | null> {
  const [row] = await db
    .select({
      shift: shifts,
      branch: branches,
      businessUnit: businessUnits,
      staff: users,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .innerJoin(users, eq(users.id, shifts.staffId))
    .where(and(shiftHasActiveMember(staffId), eq(shifts.status, "OPEN")))
    .limit(1);

  if (!row) return null;

  // Stock, totals, and recent transactions only depend on the shift id, so
  // they can all be fetched in one concurrent batch.
  const [stock, totals, recentTransactions, expenses, members] = await Promise.all([
    getShiftStock(row.shift.id),
    getShiftTotals(row.shift.id),
    getTransactionSummaries(row.shift.id, 8),
    getShiftExpenses(row.shift.id),
    getShiftMembers(row.shift.id),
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
      businessUnitId: row.branch.businessUnitId,
      businessUnitName: row.businessUnit.name,
    },
    staff: { id: row.staff.id, name: row.staff.name },
    members,
    totals,
    expectedCash: totals.expectedCash,
    activityKey: shiftActivityKey(totals, stock),
    stock: stock.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      category: item.category,
      unitPrice: item.unitPrice,
      openingStock: item.openingStock,
      restockedQty: item.restockedQty,
      soldQty: item.soldQty,
      wasteQty: item.wasteQty,
      totalStock: item.openingStock + item.restockedQty,
      remaining: Math.max(
        0,
        item.openingStock + item.restockedQty - item.soldQty,
      ),
    })),
    recentTransactions,
    expenses,
  };
}

export type ShiftDetail = {
  id: string;
  status: "OPEN" | "CLOSED" | "CANCELLED";
  openingCash: number;
  closingCash: number | null;
  expectedCash: number | null;
  cashDifference: number | null;
  actualSettlement: number | null;
  settlementStatus: "PENDING" | "VERIFIED" | null;
  settlementNote: string | null;
  settledAt: string | null;
  settlementReceivedDate: string | null;
  settlerName: string | null;
  settlementReopenedAt: string | null;
  settlementReopenReason: string | null;
  settlementReopenCount: number;
  cancelledAt: string | null;
  cancelReason: string | null;
  forceClosedAt: string | null;
  forceClosedByName: string | null;
  forceCloseReason: string | null;
  autoClosedAt: string | null;
  completedAt: string | null;
  completedByName: string | null;
  /** Ditutup sistem dan uangnya belum diisi admin. */
  incomplete: boolean;
  notes: string | null;
  isFallbackAllocation: boolean;
  handoverUnconfirmed: boolean;
  allocationStatus: string | null;
  allocationHasDiscrepancy: boolean;
  cashToQrisChangeCount: number;
  openedAt: string;
  closedAt: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
  reopenCount: number;
  branch: { id: string; name: string; address: string | null };
  staff: { id: string; name: string; username: string };
  members: ShiftMember[];
  /** Nama semua orang di shift ini, pembuka lebih dulu. */
  staffNames: string;
  closedByName: string | null;
  /** Angka penjualan saat shift ditutup; tidak ikut berubah oleh koreksi admin. */
  closingSales: { total: number; cash: number; qris: number };
  totals: ShiftTotals;
  stock: {
    id: string;
    productName: string;
    category: string;
    unitPrice: number;
    openingStock: number;
    restockedQty: number;
    soldQty: number;
    wasteQty: number;
    totalStock: number;
    remaining: number;
    physicalStock: number | null;
    stockDifference: number | null;
  }[];
  transactions: TransactionSummary[];
  /** Total seluruh transaksi shift, bukan hanya halaman yang dimuat. */
  transactionTotalCount: number;
  txPage: number;
  txPageSize: number;
  txTotalPages: number;
  expenses: ShiftExpense[];
};

export type ShiftDetailOptions = {
  txPage?: number;
  txPageSize?: number;
};

/**
 * Detail lengkap satu shift. Isi `memberId` untuk membatasi ke shift yang
 * dijalankan staff tersebut; shift orang lain dianggap tidak ada.
 *
 * Transaksi dipaginasi (`txPage`, bawaan 1; `txPageSize`, bawaan 50), tetapi
 * seluruh ringkasan/agregat tetap dihitung dari SEMUA transaksi shift.
 */
export async function getShiftDetail(
  shiftId: string,
  memberId?: string,
  options: ShiftDetailOptions = {},
): Promise<ShiftDetail | null> {
  const settler = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shifts.settledById})`;
  const forceCloser = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shifts.forceClosedById})`;
  const completer = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shifts.completedById})`;
  const closer = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shifts.closedById})`;
  const [row] = await db
    .select({
      shift: shifts,
      branch: branches,
      staff: users,
      settlerName: settler,
      forceClosedByName: forceCloser,
      closedByName: closer,
      completedByName: completer,
      incomplete: shiftIncomplete,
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
      cashToQrisChangeCount: cashToQrisChangeCount.mapWith(Number),
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shifts.staffId))
    .where(
      memberId
        ? and(eq(shifts.id, shiftId), shiftHasMember(memberId))
        : eq(shifts.id, shiftId),
    )
    .limit(1);

  if (!row) return null;

  const [stock, totals, transactionTotalCount, expenses, members] =
    await Promise.all([
      getShiftStock(shiftId),
      getShiftTotals(shiftId),
      getShiftTransactionCount(shiftId),
      getShiftExpenses(shiftId),
      getShiftMembers(shiftId),
    ]);
  const txPaging = shiftTransactionPaging(
    transactionTotalCount,
    options.txPage,
    options.txPageSize,
  );
  const shiftTransactions = await getTransactionSummaries(
    shiftId,
    txPaging.txPageSize,
    txPaging.txOffset,
  );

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
    actualSettlement: row.shift.actualSettlement,
    settlementStatus: row.shift.settlementStatus,
    settlementNote: row.shift.settlementNote,
    settledAt: row.shift.settledAt?.toISOString() ?? null,
    settlementReceivedDate:
      row.shift.settlementReceivedDate?.toISOString() ?? null,
    settlerName: row.settlerName,
    settlementReopenedAt:
      row.shift.settlementReopenedAt?.toISOString() ?? null,
    settlementReopenReason: row.shift.settlementReopenReason,
    settlementReopenCount: row.shift.settlementReopenCount,
    cancelledAt: row.shift.cancelledAt?.toISOString() ?? null,
    cancelReason: row.shift.cancelReason,
    forceClosedAt: row.shift.forceClosedAt?.toISOString() ?? null,
    forceClosedByName: row.forceClosedByName,
    forceCloseReason: row.shift.forceCloseReason,
    autoClosedAt: row.shift.autoClosedAt?.toISOString() ?? null,
    completedAt: row.shift.completedAt?.toISOString() ?? null,
    completedByName: row.completedByName,
    incomplete: row.incomplete,
    notes: row.shift.notes,
    isFallbackAllocation: row.shift.isFallbackAllocation,
    handoverUnconfirmed: row.handoverUnconfirmed,
    allocationStatus: row.allocationStatus,
    allocationHasDiscrepancy: row.allocationHasDiscrepancy,
    cashToQrisChangeCount: row.cashToQrisChangeCount,
    openedAt: row.shift.openedAt.toISOString(),
    closedAt: row.shift.closedAt?.toISOString() ?? null,
    reopenedAt: row.shift.reopenedAt?.toISOString() ?? null,
    reopenReason: row.shift.reopenReason,
    reopenCount: row.shift.reopenCount,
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
    members,
    staffNames: members.map((member) => member.name).join(" & "),
    closedByName: row.closedByName,
    closingSales: {
      total: row.shift.totalSales,
      cash: row.shift.totalCashSales,
      qris: row.shift.totalQrisSales,
    },
    totals,
    stock: stock.map((item) => {
      const totalStock = item.openingStock + item.restockedQty;
      const remaining = Math.max(0, totalStock - item.soldQty);
      return {
        id: item.id,
        productName: item.productName,
        category: item.category,
        unitPrice: item.unitPrice,
        openingStock: item.openingStock,
        restockedQty: item.restockedQty,
        soldQty: item.soldQty,
        wasteQty: item.wasteQty,
        totalStock,
        remaining,
        physicalStock: item.physicalStock,
        stockDifference:
          item.physicalStock !== null
            ? item.physicalStock + item.wasteQty - remaining
            : null,
      };
    }),
    transactions: shiftTransactions,
    transactionTotalCount,
    txPage: txPaging.txPage,
    txPageSize: txPaging.txPageSize,
    txTotalPages: txPaging.txTotalPages,
    expenses,
  };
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
      reopenCount: shifts.reopenCount,
      incomplete: shiftIncomplete,
      branchName: branches.name,
      staffNames: shiftStaffNames,
      memberCount:
        sql<number>`(select count(*) from ${shiftMembers} where ${shiftMembers.shiftId} = ${shifts.id})`.mapWith(Number),
      /** Penjualan staff ini saja; sama dengan `totalSales` bila jaga sendiri. */
      ownSales:
        sql<number>`(select coalesce(sum(${transactions.total}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.staffId} = ${staffId} and ${countedTransaction})`.mapWith(Number),
      ownTransactions:
        sql<number>`(select count(*) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.staffId} = ${staffId} and ${countedTransaction})`.mapWith(Number),
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(shiftHasMember(staffId))
    .orderBy(desc(shifts.openedAt))
    .limit(limit);

  return rows.map((row) => ({
    ...row,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt?.toISOString() ?? null,
  }));
}

export type StaffShiftRow = Awaited<
  ReturnType<typeof getStaffShiftHistory>
>[number];

export async function getLastClosedShift(staffId: string) {
  const [row] = await db
    .select({
      id: shifts.id,
      closedById: shifts.closedById,
      openedAt: shifts.openedAt,
      closedAt: shifts.closedAt,
      totalSales: shifts.totalSales,
      totalTransactions: shifts.totalTransactions,
      cashDifference: shifts.cashDifference,
      openingCash: shifts.openingCash,
      incomplete: shiftIncomplete,
      branchName: branches.name,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(shiftHasMember(staffId), eq(shifts.status, "CLOSED")))
    .orderBy(desc(shifts.openedAt))
    .limit(1);

  return row
    ? {
        ...row,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
      }
    : null;
}

/** Shift yang sedang berjalan beserta omzet live-nya, untuk dashboard admin. */
export async function getOpenShiftsOverview(businessUnitId?: string) {
  const clauses = [eq(shifts.status, "OPEN")];
  if (businessUnitId) {
    clauses.push(branchUnitCondition(shifts.branchId, businessUnitId));
  }
  const rows = await db
    .select({
      id: shifts.id,
      openedAt: shifts.openedAt,
      openingCash: shifts.openingCash,
      staffName: shiftStaffNames,
      branchName: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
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
      cashToQrisChangeCount: cashToQrisChangeCount.mapWith(Number),
      sales: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
        Number,
      ),
      transactionCount: sql<number>`count(${transactions.id})`.mapWith(Number),
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .leftJoin(
      transactions,
      and(eq(transactions.shiftId, shifts.id), countedTransaction),
    )
    .where(and(...clauses))
    .groupBy(
      shifts.id,
      shifts.openedAt,
      shifts.openingCash,
      branches.name,
      branches.businessUnitId,
      businessUnits.name,
    )
    .orderBy(desc(shifts.openedAt));

  return rows.map((row) => ({ ...row, openedAt: row.openedAt.toISOString() }));
}

/** Ada shift OPEN di cabang ini? Dipakai sebelum menonaktifkan cabang. */
export async function hasOpenShift(branchId: string) {
  const [row] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.branchId, branchId), eq(shifts.status, "OPEN")))
    .limit(1);
  return Boolean(row);
}

/**
 * Shift OPEN per cabang untuk layar Buka shift: cabang itu tidak bisa dibuka
 * lagi, dan `canJoin` menandai staff yang diizinkan admin bergabung.
 */
export async function listRunningShiftsForStaff(staffId: string) {
  const rows = await db
    .select({
      id: shifts.id,
      branchId: shifts.branchId,
      branchName: branches.name,
      openedAt: shifts.openedAt,
      staffNames: shiftStaffNames,
      canJoin: sql<boolean>`exists (select 1 from ${branchJoinStaff} where ${branchJoinStaff.branchId} = ${shifts.branchId} and ${branchJoinStaff.staffId} = ${staffId})`,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(eq(shifts.status, "OPEN"))
    .orderBy(asc(branches.name));
  // Yang dijadwalkan di cabang itu boleh bergabung tanpa didaftarkan lagi.
  const days = [...new Set(rows.map((row) => jakartaDateKey(row.openedAt)))];
  const scheduled = new Map(
    await Promise.all(
      days.map(
        async (day) =>
          [day, (await getStaffSchedule(staffId, day))?.branchId] as const,
      ),
    ),
  );
  return rows.map((row) => ({
    ...row,
    canJoin:
      row.canJoin ||
      scheduled.get(jakartaDateKey(row.openedAt)) === row.branchId,
    openedAt: row.openedAt.toISOString(),
  }));
}

export type RunningShift = Awaited<
  ReturnType<typeof listRunningShiftsForStaff>
>[number];

/** Staff ini masih ikut shift OPEN tersebut (pembuka atau anggota)? */
export async function isActiveShiftMember(
  executor: DbExecutor,
  shiftId: string,
  staffId: string,
) {
  const [row] = await executor
    .select({ staffId: shiftMembers.staffId })
    .from(shiftMembers)
    .where(
      and(
        eq(shiftMembers.shiftId, shiftId),
        eq(shiftMembers.staffId, staffId),
        eq(shiftMembers.isActive, true),
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Kunci (`FOR UPDATE`) shift OPEN yang diikuti staff. Semua penulisan ke shift
 * (transaksi, pengeluaran, tutup) memakai kunci yang sama agar tidak balapan.
 * Keanggotaan dibaca setelah kunci didapat supaya orang yang baru keluar
 * tidak lolos.
 */
export async function lockOpenShift(
  tx: DbExecutor,
  shiftId: string,
  staffId: string,
) {
  const [row] = await tx
    .select({
      id: shifts.id,
      branchId: shifts.branchId,
      openingCash: shifts.openingCash,
    })
    .from(shifts)
    .where(
      and(
        eq(shifts.id, shiftId),
        eq(shifts.status, "OPEN"),
      ),
    )
    .for("update")
    .limit(1);
  if (!row || !(await isActiveShiftMember(tx, shiftId, staffId))) return null;
  return row;
}

/** Jumlah shift yang sudah ditutup tetapi belum diverifikasi setorannya (L13). */
export async function countPendingSettlements(businessUnitId?: string) {
  const clauses = [
    eq(shifts.status, "CLOSED"),
    eq(shifts.settlementStatus, "PENDING"),
    sql`not ${shiftIncomplete}`,
  ];
  if (businessUnitId) {
    clauses.push(branchUnitCondition(shifts.branchId, businessUnitId));
  }
  const [row] = await db
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      closingCash:
        sql<number>`coalesce(sum(${shifts.closingCash}), 0)`.mapWith(Number),
    })
    .from(shifts)
    .where(and(...clauses));
  return { count: row?.count ?? 0, closingCash: row?.closingCash ?? 0 };
}

export const SETTLEMENT_APPROVAL_SORT_KEYS = ["closedAt", "closingCash"] as const;
export type SettlementApprovalSortKey =
  (typeof SETTLEMENT_APPROVAL_SORT_KEYS)[number];

/**
 * Antrian serah-terima & verifikasi setoran shift (L13, AUDIT F04). Default
 * urut tutup terlama dulu saat PENDING, terbaru dulu untuk riwayat VERIFIED.
 * `INCOMPLETE` adalah shift yang ditutup sistem dan uangnya belum diisi.
 */
export async function listSettlementApprovals(
  status: "PENDING" | "INCOMPLETE" | "VERIFIED",
  table: TableQuery<SettlementApprovalSortKey>,
  businessUnitId?: string,
) {
  const settler = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shifts.settledById})`;
  const cashSales = sql<number>`(select coalesce(sum(${cashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})`;
  const pendingQrisSales = sql<number>`(select coalesce(sum(${nonCashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.paymentMethod} = 'QRIS' and ${transactions.qrisStatus} = 'PENDING' and ${countedTransaction})`;
  const disputedQrisSales = sql<number>`(select coalesce(sum(${nonCashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${disputedQris})`;
  const totalExpenses = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id} and ${countedExpense})`;
  const approvedExpenses = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id} and ${approvedExpense})`;
  const stockVarianceItems = sql<number>`(select count(*) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id} and ${shiftStock.physicalStock} is not null and (${shiftStock.physicalStock} + ${shiftStock.wasteQty}) <> (${shiftStock.openingStock} + ${shiftStock.restockedQty} - ${shiftStock.soldQty}))`;
  const uncountedStockItems = sql<number>`(select count(*) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id} and ${shiftStock.physicalStock} is null)`;
  const restockedQty = sql<number>`(select coalesce(sum(${shiftStock.restockedQty}), 0) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id})`;
  const wasteQty = sql<number>`(select coalesce(sum(${shiftStock.wasteQty}), 0) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id})`;
  const physicalStockQty = sql<number>`(select coalesce(sum(${shiftStock.physicalStock}), 0) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id} and ${shiftStock.physicalStock} is not null)`;
  const expectedRemainingQty = sql<number>`(select coalesce(sum(${shiftStock.openingStock} + ${shiftStock.restockedQty} - ${shiftStock.soldQty}), 0) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id})`;
  const stockDifferenceQty = sql<number>`(select coalesce(sum((${shiftStock.physicalStock} + ${shiftStock.wasteQty}) - (${shiftStock.openingStock} + ${shiftStock.restockedQty} - ${shiftStock.soldQty})), 0) from ${shiftStock} where ${shiftStock.shiftId} = ${shifts.id} and ${shiftStock.physicalStock} is not null)`;

  const clauses: SQL[] = [
    eq(shifts.status, "CLOSED"),
    eq(shifts.settlementStatus, status === "VERIFIED" ? "VERIFIED" : "PENDING"),
    status === "INCOMPLETE" ? shiftIncomplete : sql`not ${shiftIncomplete}`,
  ];
  if (businessUnitId) {
    clauses.push(branchUnitCondition(shifts.branchId, businessUnitId));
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
  const sortColumn =
    table.sort === "closingCash" ? shifts.closingCash : shifts.closedAt;

  const [rows, [summary]] = await Promise.all([
    db
      .select({
        id: shifts.id,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        openingCash: shifts.openingCash,
        closingCash: shifts.closingCash,
        actualSettlement: shifts.actualSettlement,
        settlementStatus: shifts.settlementStatus,
        settlementNote: shifts.settlementNote,
        settledAt: shifts.settledAt,
        settlementReceivedDate: shifts.settlementReceivedDate,
        settlementReopenedAt: shifts.settlementReopenedAt,
        settlementReopenCount: shifts.settlementReopenCount,
        settlementReopenReason: shifts.settlementReopenReason,
        settlerName: settler,
        notes: shifts.notes,
        cashSales: cashSales.mapWith(Number),
        pendingQrisSales: pendingQrisSales.mapWith(Number),
        disputedQrisSales: disputedQrisSales.mapWith(Number),
        totalExpenses: totalExpenses.mapWith(Number),
        approvedExpenses: approvedExpenses.mapWith(Number),
        stockVarianceItems: stockVarianceItems.mapWith(Number),
        uncountedStockItems: uncountedStockItems.mapWith(Number),
        restockedQty: restockedQty.mapWith(Number),
        wasteQty: wasteQty.mapWith(Number),
        physicalStockQty: physicalStockQty.mapWith(Number),
        expectedRemainingQty: expectedRemainingQty.mapWith(Number),
        stockDifferenceQty: stockDifferenceQty.mapWith(Number),
        staffName: shiftStaffNames,
        branchName: branches.name,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(where)
      .orderBy(
        table.dir === "asc" ? asc(sortColumn) : desc(sortColumn),
        desc(shifts.id),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        closingCash:
          sql<number>`coalesce(sum(${shifts.closingCash}), 0)`.mapWith(Number),
      })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => {
      const pendingExpenses = row.totalExpenses - row.approvedExpenses;
      const finalObligation =
        calculateExpectedCash(
          row.openingCash,
          row.cashSales,
          row.approvedExpenses,
        ) + row.disputedQrisSales;
      return {
        ...row,
        pendingExpenses,
        finalObligation,
        settlementDifference:
          row.actualSettlement !== null
            ? row.actualSettlement - finalObligation
            : null,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
        settledAt: row.settledAt?.toISOString() ?? null,
        settlementReceivedDate:
          row.settlementReceivedDate?.toISOString() ?? null,
        settlementReopenedAt: row.settlementReopenedAt?.toISOString() ?? null,
      };
    }),
    total: summary?.count ?? 0,
    totalClosingCash: summary?.closingCash ?? 0,
  };
}
