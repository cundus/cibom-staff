import { and, asc, desc, eq, ilike, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  expenseCategories,
  shiftExpenses,
  shifts,
  transactions,
  users,
} from "@/db/schema";
import { OVER_CASH_MIN_AMOUNT } from "@/lib/expense-rules";
import {
  branchUnitCondition,
  cashPortion,
  countedTransaction,
  expenseCreatorId,
  likePattern,
  type TableQuery,
} from "./shared";

/**
 * Total pengeluaran shift ini melebihi uang tunai yang pernah ada di laci
 * (modal + penjualan tunai): biasanya salah ketik nominal. Hanya menandai
 * pengeluaran besar, sama dengan aturan saat staff mencatat.
 */
export const expenseOverCash = sql<boolean>`(${shiftExpenses.amount} >= ${OVER_CASH_MIN_AMOUNT} and exists (
  select 1 from ${shifts}
  where ${shifts.id} = ${shiftExpenses.shiftId}
    and (select coalesce(sum(se2.amount), 0) from ${shiftExpenses} se2 where se2.shift_id = ${shifts.id} and se2.status in ('PENDING', 'APPROVED'))
      > ${shifts.openingCash} + (select coalesce(sum(${cashPortion}), 0) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${countedTransaction})
))`;

/** Kategori aktif untuk pilihan staff saat mencatat pengeluaran. */
export async function getActiveExpenseCategoryOptions() {
  return db
    .select({
      id: expenseCategories.id,
      name: expenseCategories.name,
      maxAmount: expenseCategories.maxAmount,
      requireReceiptPhoto: expenseCategories.requireReceiptPhoto,
    })
    .from(expenseCategories)
    .where(eq(expenseCategories.isActive, true))
    .orderBy(asc(expenseCategories.sortOrder), asc(expenseCategories.name));
}

export type ExpenseCategoryOption = Awaited<
  ReturnType<typeof getActiveExpenseCategoryOptions>
>[number];

/** Semua kategori untuk halaman master, dengan jumlah & total pemakaian. */
export async function getExpenseCategoryList() {
  const rows = await db
    .select({
      id: expenseCategories.id,
      name: expenseCategories.name,
      maxAmount: expenseCategories.maxAmount,
      requireReceiptPhoto: expenseCategories.requireReceiptPhoto,
      isActive: expenseCategories.isActive,
      sortOrder: expenseCategories.sortOrder,
      createdAt: expenseCategories.createdAt,
      expenseCount: sql<number>`(select count(*) from ${shiftExpenses} where ${shiftExpenses.categoryId} = ${expenseCategories.id})`.mapWith(Number),
    })
    .from(expenseCategories)
    .orderBy(asc(expenseCategories.sortOrder), asc(expenseCategories.name));
  return rows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() }));
}

export type ExpenseCategoryRow = Awaited<
  ReturnType<typeof getExpenseCategoryList>
>[number];

/** Ambil kategori aktif beserta batas nominalnya; `null` bila tidak ada/nonaktif. */
export async function getActiveExpenseCategory(id: string) {
  const [row] = await db
    .select({
      id: expenseCategories.id,
      name: expenseCategories.name,
      maxAmount: expenseCategories.maxAmount,
      requireReceiptPhoto: expenseCategories.requireReceiptPhoto,
    })
    .from(expenseCategories)
    .where(and(eq(expenseCategories.id, id), eq(expenseCategories.isActive, true)))
    .limit(1);
  return row ?? null;
}

/** Kategori aktif dengan id ini ada? */
export async function isActiveExpenseCategory(id: string) {
  return Boolean(await getActiveExpenseCategory(id));
}

export async function expenseCategoryExists(id: string) {
  const [row] = await db
    .select({ id: expenseCategories.id })
    .from(expenseCategories)
    .where(eq(expenseCategories.id, id))
    .limit(1);
  return Boolean(row);
}

/** Nama kategori (case-insensitive) sudah dipakai kategori lain? */
export async function isExpenseCategoryNameTaken(name: string, excludeId?: string) {
  const sameName = eq(sql`lower(${expenseCategories.name})`, name.toLowerCase());
  const [row] = await db
    .select({ id: expenseCategories.id })
    .from(expenseCategories)
    .where(excludeId ? and(sameName, ne(expenseCategories.id, excludeId)) : sameName)
    .limit(1);
  return Boolean(row);
}

/** Jumlah pengeluaran yang menunggu persetujuan. */
export async function countPendingExpenses(businessUnitId?: string) {
  const clauses = [eq(shiftExpenses.status, "PENDING")];
  if (businessUnitId) {
    clauses.push(
      sql`${shiftExpenses.shiftId} in (select ${shifts.id} from ${shifts} where ${branchUnitCondition(shifts.branchId, businessUnitId)})`,
    );
  }
  const [row] = await db
    .select({
      count: sql<number>`count(*)`.mapWith(Number),
      amount: sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      aboveLimitCount:
        sql<number>`count(*) filter (where ${shiftExpenses.isAboveLimit})`.mapWith(Number),
    })
    .from(shiftExpenses)
    .where(and(...clauses));
  return {
    count: row?.count ?? 0,
    amount: row?.amount ?? 0,
    aboveLimitCount: row?.aboveLimitCount ?? 0,
  };
}

export const EXPENSE_APPROVAL_SORT_KEYS = ["createdAt", "amount"] as const;
export type ExpenseApprovalSortKey = (typeof EXPENSE_APPROVAL_SORT_KEYS)[number];

/**
 * Antrian persetujuan pengeluaran (semua periode). Default urut terlama dulu
 * agar yang paling lama menunggu diproses lebih dulu.
 */
export async function listExpenseApprovals(
  status: "PENDING" | "APPROVED" | "REJECTED",
  table: TableQuery<ExpenseApprovalSortKey>,
  options: { businessUnitId?: string } = {},
) {
  const reviewer = sql<string | null>`(select ${users.name} from ${users} where ${users.id} = ${shiftExpenses.reviewedById})`;
  const shiftExpenseCount = sql<number>`(select count(*) from ${shiftExpenses} se2 where se2.shift_id = ${shiftExpenses.shiftId} and se2.status <> 'REJECTED')`;
  // Bahan yang disebut di keterangan dan juga dikirim gudang ke cabang itu dalam
  // 24 jam sebelumnya: bisa jadi biaya yang sama tercatat dua kali.
  const alsoDelivered = sql<string | null>`(
    select string_agg(distinct rm.name, ', ') from raw_materials rm
    where lower(${shiftExpenses.description}) ~ ('\\m' || regexp_replace(split_part(lower(rm.name), ' ', 1), '[^a-z0-9]', '', 'g') || '\\M')
      and length(regexp_replace(split_part(lower(rm.name), ' ', 1), '[^a-z0-9]', '', 'g')) >= 3
      and (
        exists (
          select 1 from outlet_request_items i
          join outlet_requests r on r.id = i.request_id
          where i.raw_material_id = rm.id and r.branch_id = ${shifts.branchId}
            and r.status not in ('PENDING', 'CANCELLED', 'REJECTED', 'NOT_NEEDED')
            and r.handled_at between ${shiftExpenses.createdAt} - interval '24 hours' and ${shiftExpenses.createdAt}
        )
        or exists (
          select 1 from restock_material_items i
          join stock_allocations a on a.id = i.allocation_id
          where i.raw_material_id = rm.id and a.branch_id = ${shifts.branchId}
            and a.status <> 'CANCELLED'
            and a.created_at between ${shiftExpenses.createdAt} - interval '24 hours' and ${shiftExpenses.createdAt}
        )
      )
  )`;
  const clauses: SQL[] = [eq(shiftExpenses.status, status)];
  if (options.businessUnitId) {
    clauses.push(
      branchUnitCondition(shifts.branchId, options.businessUnitId),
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
  const sortColumn =
    table.sort === "amount" ? shiftExpenses.amount : shiftExpenses.createdAt;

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
        categoryName: expenseCategories.name,
        reviewNote: shiftExpenses.reviewNote,
        reviewedAt: shiftExpenses.reviewedAt,
        reviewReopenedAt: shiftExpenses.reviewReopenedAt,
        reviewReopenCount: shiftExpenses.reviewReopenCount,
        reviewReopenReason: shiftExpenses.reviewReopenReason,
        reviewerName: reviewer,
        createdAt: shiftExpenses.createdAt,
        shiftStatus: shifts.status,
        shiftClosedAt: shifts.closedAt,
        settlementStatus: shifts.settlementStatus,
        shiftExpenseCount: shiftExpenseCount.mapWith(Number),
        alsoDelivered,
        overCash: expenseOverCash.mapWith(Boolean),
        staffName: users.name,
        branchName: branches.name,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(users, eq(users.id, expenseCreatorId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
      .where(where)
      .orderBy(
        table.dir === "asc" ? asc(sortColumn) : desc(sortColumn),
        desc(shiftExpenses.id),
      )
      .limit(table.pageSize)
      .offset(table.offset),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount: sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
      })
      .from(shiftExpenses)
      .innerJoin(shifts, eq(shifts.id, shiftExpenses.shiftId))
      .innerJoin(users, eq(users.id, expenseCreatorId))
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .leftJoin(expenseCategories, eq(expenseCategories.id, shiftExpenses.categoryId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      reviewReopenedAt: row.reviewReopenedAt?.toISOString() ?? null,
      shiftClosedAt: row.shiftClosedAt?.toISOString() ?? null,
    })),
    total: summary?.count ?? 0,
    totalAmount: summary?.amount ?? 0,
  };
}
