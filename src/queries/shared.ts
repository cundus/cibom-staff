import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import {
  branches,
  shiftExpenses,
  shiftMembers,
  shifts,
  transactions,
} from "@/db/schema";

/** Nama semua orang yang menjalankan shift, pembuka lebih dulu ("Ani & Budi"). */
export const shiftStaffNames = sql<string>`(
  select string_agg(member_user.name || case when member.is_training then ' (training)' else '' end, ' & ' order by (member.staff_id = ${shifts.staffId}) desc, member.joined_at)
  from shift_members member
  join users member_user on member_user.id = member.staff_id
  where member.shift_id = ${shifts.id}
)`;

/** Ditutup sistem jam 02.00 dan uangnya belum diisi admin. */
export const shiftIncomplete = sql<boolean>`(${shifts.autoClosedAt} is not null and ${shifts.closingCash} is null)`;

/** Shift dibuka dari catatan staff yang belum disetujui dapur atau admin. */
export const shiftHandoverUnconfirmed = sql<boolean>`exists (
  select 1 from stock_handovers handover
  join stock_allocations package on package.id = handover.allocation_id
  where package.shift_id = ${shifts.id} and handover.status = 'PENDING'
)`.mapWith(Boolean);

/** Shift yang dijalankan staff ini, sebagai pembuka maupun anggota. */
export function shiftHasMember(staffId: string | AnyPgColumn): SQL {
  return sql`exists (select 1 from ${shiftMembers} where ${shiftMembers.shiftId} = ${shifts.id} and ${shiftMembers.staffId} = ${staffId})`;
}

/** Shift OPEN yang sedang diikuti staff ini (belum keluar). */
export function shiftHasActiveMember(staffId: string): SQL {
  return sql`exists (select 1 from ${shiftMembers} where ${shiftMembers.shiftId} = ${shifts.id} and ${shiftMembers.staffId} = ${staffId} and ${shiftMembers.isActive})`;
}

/** Penginput pengeluaran; data tanpa penginput dianggap milik pembuka shift. */
export const expenseCreatorId = sql<string>`coalesce(${shiftExpenses.createdById}, ${shifts.staffId})`;

/** Filter rentang waktu (sudah dikonversi ke Date) untuk query transaksi. */
export type DateFilter = {
  from: Date;
  to: Date;
  branchId?: string;
  staffId?: string;
  businessUnitId?: string;
};

/** Filter laporan dalam bentuk date key Jakarta (`YYYY-MM-DD`). */
export type ReportFilters = {
  fromKey: string;
  toKey: string;
  branchId?: string;
  staffId?: string;
  businessUnitId?: string;
};

/**
 * Kondisi kolom cabang termasuk unit usaha tertentu. Memakai subquery agar
 * query lama tidak perlu menambah join `branches` hanya untuk filter ini.
 */
export function branchUnitCondition(
  column: AnyPgColumn,
  businessUnitId: string,
): SQL {
  return sql`${column} in (select ${branches.id} from ${branches} where ${branches.businessUnitId} = ${businessUnitId})`;
}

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

/** Transaksi yang dihitung di laporan/kas: semua kecuali yang sudah di-void (R02). */
export const countedTransaction = sql`${transactions.status} <> 'VOID'`;

export function transactionConditions(filters: DateFilter) {
  const clauses: SQL[] = [
    countedTransaction,
    gte(transactions.createdAt, filters.from),
    lte(transactions.createdAt, filters.to),
  ];
  if (filters.branchId) clauses.push(eq(transactions.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(transactions.staffId, filters.staffId));
  if (filters.businessUnitId) {
    clauses.push(branchUnitCondition(transactions.branchId, filters.businessUnitId));
  }
  return and(...clauses);
}

/**
 * Bagian transaksi yang benar-benar masuk laci: seluruh total untuk tunai,
 * hanya bagian tunai untuk bayar campur. Semua hitungan kas WAJIB memakai ini,
 * bukan `total` yang difilter `CASH`.
 */
export const cashPortion = sql<number>`(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.total} else ${transactions.splitCashAmount} end)`;

/**
 * Bagian transaksi yang masuk rekening (QRIS/non-tunai). Semua hitungan
 * rekonsiliasi QRIS WAJIB memakai ini. `cashPortion + nonCashPortion = total`.
 */
export const nonCashPortion = sql<number>`(case when ${transactions.paymentMethod} = 'CASH' then 0 else ${transactions.total} - ${transactions.splitCashAmount} end)`;

/** Kolom agregat omzet (total, tunai, QRIS, jumlah transaksi) dari tabel transaksi. */
export const salesSumColumns = {
  totalSales:
    sql<number>`coalesce(sum(${transactions.total}) filter (where ${countedTransaction}), 0)`.mapWith(
      Number,
    ),
  totalCashSales:
    sql<number>`coalesce(sum(${cashPortion}) filter (where ${countedTransaction}), 0)`.mapWith(
      Number,
    ),
  totalQrisSales:
    sql<number>`coalesce(sum(${nonCashPortion}) filter (where ${countedTransaction}), 0)`.mapWith(
      Number,
    ),
  totalTransactions:
    sql<number>`count(*) filter (where ${countedTransaction})`.mapWith(Number),
};

/** Escape `%`, `_`, dan `\` agar input pencarian aman dipakai di ILIKE. */
export function likePattern(q: string) {
  return `%${q.replace(/[\\%_]/g, "\\$&")}%`;
}

/**
 * Pengeluaran yang dihitung di total kas dan laporan: semua kecuali yang
 * ditolak admin atau dibatalkan (PENDING ikut, karena uangnya sudah keluar
 * dari laci).
 */
export const countedExpense = sql`${shiftExpenses.status} <> 'REJECTED' and ${shiftExpenses.status} <> 'CANCELLED'`;

/** Pengeluaran yang sudah disetujui; hanya ini yang mengurangi kewajiban setor final. */
export const approvedExpense = sql`${shiftExpenses.status} = 'APPROVED'`;

/** Transaksi QRIS tanpa nomor referensi. */
export const missingQrisReference = sql`${transactions.paymentMethod} = 'QRIS' and coalesce(trim(${transactions.qrisReference}), '') = '' and ${countedTransaction}`;

/** Transaksi QRIS yang ditolak/bermasalah saat rekonsiliasi mutasi. */
export const disputedQris = sql`${transactions.paymentMethod} = 'QRIS' and ${transactions.qrisStatus} = 'DISPUTED' and ${countedTransaction}`;

/**
 * Jumlah transaksi dalam satu shift yang uang tunainya berkurang akibat
 * koreksi staff (H06): Tunai → QRIS, Tunai → campur, campur → QRIS, atau
 * bagian tunai campur dikecilkan. Dipakai untuk penanda anomali > 3 transaksi.
 */
export const cashToQrisChangeCount =
  sql<number>`(select count(*) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.originalPaymentMethod} is not null and (case when ${transactions.originalPaymentMethod} = 'CASH' then ${transactions.total} else ${transactions.originalSplitCashAmount} end) > ${cashPortion})`;
