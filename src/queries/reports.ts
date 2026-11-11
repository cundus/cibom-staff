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
import { branches, shiftExpenses, shifts, transactions, users } from "@/db/schema";
import { jakartaRange } from "@/lib/format";
import { getAllBranchOptions } from "./branches";
import { likePattern, type ReportFilters } from "./shared";
import { getStaffOptions } from "./users";

function shiftFilterClauses(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const clauses: SQL[] = [gte(shifts.openedAt, from), lte(shifts.openedAt, to)];
  if (filters.branchId) clauses.push(eq(shifts.branchId, filters.branchId));
  if (filters.staffId) clauses.push(eq(shifts.staffId, filters.staffId));
  return clauses;
}

/** Subquery total pengeluaran per shift (dipakai sebagai kolom). */
const shiftExpenseTotal = sql<number>`(select coalesce(sum(${shiftExpenses.amount}), 0) from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shifts.id})`;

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

/** Shift yang dibuka dalam rentang filter, dengan snapshot total saat tutup. */
export async function getReportShifts(filters: ReportFilters) {
  return db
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
  const clauses = shiftFilterClauses(filters);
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
