import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import { shiftExpenses, transactions } from "@/db/schema";

/** Filter rentang waktu (sudah dikonversi ke Date) untuk query transaksi. */
export type DateFilter = {
  from: Date;
  to: Date;
  branchId?: string;
  staffId?: string;
};

/** Filter laporan dalam bentuk date key Jakarta (`YYYY-MM-DD`). */
export type ReportFilters = {
  fromKey: string;
  toKey: string;
  branchId?: string;
  staffId?: string;
};

/** Bagian `TableState` yang dibutuhkan query daftar ber-pagination. */
export type TableQuery<S extends string> = {
  sort: S | null;
  dir: "asc" | "desc";
  q: string;
  pageSize: number;
  offset: number;
};

export type SalesMetrics = {
  totalSales: number;
  totalCashSales: number;
  totalQrisSales: number;
  totalTransactions: number;
  totalItemsSold: number;
};

export function transactionConditions(filters: DateFilter) {
  const clauses: SQL[] = [
    gte(transactions.createdAt, filters.from),
    lte(transactions.createdAt, filters.to),
  ];
  if (filters.branchId) clauses.push(eq(transactions.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(transactions.staffId, filters.staffId));
  return and(...clauses);
}

/** Kolom agregat omzet (total, tunai, QRIS, jumlah transaksi) dari tabel transaksi. */
export const salesSumColumns = {
  totalSales: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(Number),
  totalCashSales:
    sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.total} else 0 end), 0)`.mapWith(
      Number,
    ),
  totalQrisSales:
    sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'QRIS' then ${transactions.total} else 0 end), 0)`.mapWith(
      Number,
    ),
  totalTransactions: sql<number>`count(*)`.mapWith(Number),
};

/** Escape `%`, `_`, dan `\` agar input pencarian aman dipakai di ILIKE. */
export function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Pengeluaran yang dihitung di total kas dan laporan: semua kecuali yang
 * ditolak admin (PENDING ikut, karena uangnya sudah keluar dari laci).
 */
export const countedExpense = sql`${shiftExpenses.status} <> 'REJECTED'`;

/** Pengeluaran yang sudah disetujui; hanya ini yang mengurangi kewajiban setor final. */
export const approvedExpense = sql`${shiftExpenses.status} = 'APPROVED'`;

/** Transaksi QRIS tanpa nomor referensi. */
export const missingQrisReference = sql`${transactions.paymentMethod} = 'QRIS' and coalesce(trim(${transactions.qrisReference}), '') = ''`;

/** Transaksi QRIS yang ditolak/bermasalah saat rekonsiliasi mutasi. */
export const disputedQris = sql`${transactions.paymentMethod} = 'QRIS' and ${transactions.qrisStatus} = 'DISPUTED'`;
