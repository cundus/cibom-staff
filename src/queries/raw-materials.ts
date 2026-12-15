import { and, asc, eq, ilike, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { businessUnits, rawMaterials, users } from "@/db/schema";
import type { RawMaterialCategory } from "@/lib/inventory";

export type RawMaterialListOptions = {
  /**
   * `undefined` = semua unit, `null` = bahan bersama lintas usaha,
   * string UUID = bahan milik unit tersebut.
   */
  businessUnitId?: string | null;
  category?: RawMaterialCategory;
  activeOnly?: boolean;
  /** Hanya bahan dengan `stockQty <= minStockQty`. */
  lowStockOnly?: boolean;
  q?: string;
};

/** Daftar bahan baku untuk halaman master & pemilih form. */
export async function listRawMaterials(
  options: RawMaterialListOptions = {},
) {
  const conditions: SQL[] = [];

  if (options.businessUnitId === null) {
    conditions.push(isNull(rawMaterials.businessUnitId));
  } else if (options.businessUnitId) {
    conditions.push(eq(rawMaterials.businessUnitId, options.businessUnitId));
  }
  if (options.category) {
    conditions.push(eq(rawMaterials.category, options.category));
  }
  if (options.activeOnly) {
    conditions.push(eq(rawMaterials.isActive, true));
  }
  if (options.lowStockOnly) {
    conditions.push(sql`${rawMaterials.stockQty} <= ${rawMaterials.minStockQty}`);
  }
  const query = options.q?.trim();
  if (query) {
    conditions.push(ilike(rawMaterials.name, `%${query}%`));
  }

  const rows = await db
    .select({
      id: rawMaterials.id,
      name: rawMaterials.name,
      category: rawMaterials.category,
      usedIn: rawMaterials.usedIn,
      isComplete: rawMaterials.isComplete,
      businessUnitId: rawMaterials.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      stockQty: rawMaterials.stockQty,
      kitchenStockQty: rawMaterials.kitchenStockQty,
      minStockQty: rawMaterials.minStockQty,
      avgUnitCostCents: rawMaterials.avgUnitCostCents,
      isActive: rawMaterials.isActive,
      createdAt: rawMaterials.createdAt,
      updatedAt: rawMaterials.updatedAt,
      createdByName: users.name,
    })
    .from(rawMaterials)
    .leftJoin(businessUnits, eq(businessUnits.id, rawMaterials.businessUnitId))
    .leftJoin(users, eq(users.id, rawMaterials.createdById))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(rawMaterials.category),
      asc(rawMaterials.name),
    );

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export type RawMaterialRow = Awaited<
  ReturnType<typeof listRawMaterials>
>[number];

/** Barang aktif yang datanya sudah lengkap untuk dropdown resep / belanja / produksi. */
export async function listActiveRawMaterials() {
  return db
    .select({
      id: rawMaterials.id,
      name: rawMaterials.name,
      category: rawMaterials.category,
      usedIn: rawMaterials.usedIn,
      isComplete: rawMaterials.isComplete,
      businessUnitId: rawMaterials.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      stockQty: rawMaterials.stockQty,
      kitchenStockQty: rawMaterials.kitchenStockQty,
      minStockQty: rawMaterials.minStockQty,
      avgUnitCostCents: rawMaterials.avgUnitCostCents,
    })
    .from(rawMaterials)
    .leftJoin(businessUnits, eq(businessUnits.id, rawMaterials.businessUnitId))
    .where(
      and(eq(rawMaterials.isActive, true), eq(rawMaterials.isComplete, true)),
    )
    .orderBy(asc(rawMaterials.category), asc(rawMaterials.name));
}

export type RawMaterialOption = Awaited<
  ReturnType<typeof listActiveRawMaterials>
>[number];

export async function getRawMaterialById(id: string) {
  const [row] = await db
    .select()
    .from(rawMaterials)
    .where(eq(rawMaterials.id, id))
    .limit(1);
  return row ?? null;
}

/** Cek nama bahan (case-insensitive) sudah dipakai bahan lain. */
export async function isRawMaterialNameTaken(
  name: string,
  excludeId?: string,
) {
  const sameName = eq(sql`lower(${rawMaterials.name})`, name.toLowerCase());
  const [row] = await db
    .select({ id: rawMaterials.id })
    .from(rawMaterials)
    .where(excludeId ? and(sameName, ne(rawMaterials.id, excludeId)) : sameName)
    .limit(1);
  return Boolean(row);
}
