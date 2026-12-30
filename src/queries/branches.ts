import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  branchJoinStaff,
  businessUnits,
  shifts,
  users,
} from "@/db/schema";

/** Cabang aktif untuk dropdown (buka shift, dsb.). */
export async function getBranchOptions() {
  return db
    .select({
      id: branches.id,
      name: branches.name,
      address: branches.address,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      openTime: branches.openTime,
      closeTime: branches.closeTime,
      lateToleranceMin: branches.lateToleranceMin,
    })
    .from(branches)
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(eq(branches.isActive, true))
    .orderBy(branches.name);
}

/** Semua cabang (aktif & nonaktif) untuk label/filter laporan. */
export async function getAllBranchOptions() {
  return db
    .select({
      id: branches.id,
      name: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(branches)
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .orderBy(branches.name);
}

export async function getBranchList() {
  const [rows, counts, joinStaff] = await Promise.all([
    db
      .select({
        id: branches.id,
        name: branches.name,
        address: branches.address,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
        businessUnitCode: businessUnits.code,
        isActive: branches.isActive,
        openTime: branches.openTime,
        closeTime: branches.closeTime,
        hasPoint: sql<boolean>`${branches.latitude} is not null`,
        createdAt: branches.createdAt,
        createdByName: users.name,
      })
      .from(branches)
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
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
    db
      .select({
        branchId: branchJoinStaff.branchId,
        id: users.id,
        name: users.name,
      })
      .from(branchJoinStaff)
      .innerJoin(users, eq(users.id, branchJoinStaff.staffId))
      .orderBy(users.name),
  ]);

  const countsByBranch = new Map(counts.map((row) => [row.branchId, row]));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    totalShifts: countsByBranch.get(row.id)?.totalShifts ?? 0,
    totalSales: countsByBranch.get(row.id)?.totalSales ?? 0,
    /** Staff yang boleh bergabung ke shift cabang ini. */
    joinStaff: joinStaff
      .filter((person) => person.branchId === row.id)
      .map(({ id, name }) => ({ id, name })),
  }));
}

export type BranchRow = Awaited<ReturnType<typeof getBranchList>>[number];

export async function countActiveBranches(businessUnitId?: string) {
  const clauses = [eq(branches.isActive, true)];
  if (businessUnitId) clauses.push(eq(branches.businessUnitId, businessUnitId));
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(branches)
    .where(and(...clauses));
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

/** Unit usaha sebuah cabang, dipakai untuk memfilter produk lewat API. */
export async function getBranchBusinessUnit(id: string) {
  const [row] = await db
    .select({
      branchId: branches.id,
      branchName: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
    })
    .from(branches)
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(eq(branches.id, id))
    .limit(1);
  return row ?? null;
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
