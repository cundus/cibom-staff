import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, businessUnits, products } from "@/db/schema";

/** Semua unit usaha + hitungan cabang & produk aktif untuk tabel admin. */
export async function listBusinessUnits() {
  const rows = await db
    .select({
      id: businessUnits.id,
      code: businessUnits.code,
      name: businessUnits.name,
      isActive: businessUnits.isActive,
      sortOrder: businessUnits.sortOrder,
      createdAt: businessUnits.createdAt,
      updatedAt: businessUnits.updatedAt,
      branchCount: sql<number>`(
        select count(*)
        from ${branches}
        where ${branches.businessUnitId} = ${businessUnits.id}
      )`.mapWith(Number),
      activeBranchCount: sql<number>`(
        select count(*)
        from ${branches}
        where ${branches.businessUnitId} = ${businessUnits.id}
          and ${branches.isActive} = true
      )`.mapWith(Number),
      activeProductCount: sql<number>`(
        select count(*)
        from ${products}
        where ${products.businessUnitId} = ${businessUnits.id}
          and ${products.isActive} = true
      )`.mapWith(Number),
    })
    .from(businessUnits)
    .orderBy(asc(businessUnits.sortOrder), asc(businessUnits.name));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export type BusinessUnitListItem = Awaited<
  ReturnType<typeof listBusinessUnits>
>[number];

/** Unit usaha aktif untuk dropdown form & filter. */
export async function listActiveBusinessUnits() {
  return db
    .select({
      id: businessUnits.id,
      code: businessUnits.code,
      name: businessUnits.name,
      sortOrder: businessUnits.sortOrder,
    })
    .from(businessUnits)
    .where(eq(businessUnits.isActive, true))
    .orderBy(asc(businessUnits.sortOrder), asc(businessUnits.name));
}

export type BusinessUnitOption = Awaited<
  ReturnType<typeof listActiveBusinessUnits>
>[number];

export async function getBusinessUnitById(id: string) {
  const [row] = await db
    .select()
    .from(businessUnits)
    .where(eq(businessUnits.id, id))
    .limit(1);
  return row ?? null;
}

export async function getBusinessUnitByCode(code: string) {
  const [row] = await db
    .select()
    .from(businessUnits)
    .where(eq(sql`lower(${businessUnits.code})`, code.toLowerCase()))
    .limit(1);
  return row ?? null;
}

/** Cek kode unit usaha (case-insensitive) sudah dipakai unit lain. */
export async function isBusinessUnitCodeTaken(
  code: string,
  excludeId?: string,
) {
  const sameCode = eq(sql`lower(${businessUnits.code})`, code.toLowerCase());
  const [row] = await db
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(excludeId ? and(sameCode, ne(businessUnits.id, excludeId)) : sameCode)
    .limit(1);
  return Boolean(row);
}

/** Cek nama unit usaha (case-insensitive) sudah dipakai unit lain. */
export async function isBusinessUnitNameTaken(
  name: string,
  excludeId?: string,
) {
  const sameName = eq(sql`lower(${businessUnits.name})`, name.toLowerCase());
  const [row] = await db
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(excludeId ? and(sameName, ne(businessUnits.id, excludeId)) : sameName)
    .limit(1);
  return Boolean(row);
}
