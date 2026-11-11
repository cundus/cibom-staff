import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, shifts, users } from "@/db/schema";

/** Cabang aktif untuk dropdown (buka shift, dsb.). */
export async function getBranchOptions() {
  return db
    .select({ id: branches.id, name: branches.name, address: branches.address })
    .from(branches)
    .where(eq(branches.isActive, true))
    .orderBy(branches.name);
}

/** Semua cabang (aktif & nonaktif) untuk label/filter laporan. */
export async function getAllBranchOptions() {
  return db
    .select({ id: branches.id, name: branches.name })
    .from(branches)
    .orderBy(branches.name);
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

export type BranchRow = Awaited<ReturnType<typeof getBranchList>>[number];

export async function countActiveBranches() {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(branches)
    .where(eq(branches.isActive, true));
  return row?.count ?? 0;
}

export async function branchExists(id: string) {
  const [row] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.id, id))
    .limit(1);
  return Boolean(row);
}

/** Cek nama cabang (case-insensitive) sudah dipakai cabang lain. */
export async function isBranchNameTaken(name: string, excludeId?: string) {
  const sameName = eq(sql`lower(${branches.name})`, name.toLowerCase());
  const [row] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(excludeId ? and(sameName, ne(branches.id, excludeId)) : sameName)
    .limit(1);
  return Boolean(row);
}
