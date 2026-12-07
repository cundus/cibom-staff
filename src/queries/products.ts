import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { businessUnits, products, users } from "@/db/schema";

export type ProductListOptions = {
  /**
   * Bila diisi, hanya produk aktif milik unit usaha tersebut plus produk
   * bersama (`business_unit_id IS NULL`). Kosong berarti semua produk aktif.
   */
  businessUnitId?: string;
};

/** Produk aktif untuk dropdown (buka shift, dsb.), opsional per unit usaha. */
export async function listActiveProducts(options: ProductListOptions = {}) {
  const conditions = [eq(products.isActive, true)];
  if (options.businessUnitId) {
    conditions.push(
      or(
        eq(products.businessUnitId, options.businessUnitId),
        isNull(products.businessUnitId),
      )!,
    );
  }

  return db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
    })
    .from(products)
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .where(and(...conditions))
    .orderBy(products.category, products.name);
}

/** Alias lama agar pemanggil dropdown tidak perlu berubah. */
export async function getProductOptions(options: ProductListOptions = {}) {
  return listActiveProducts(options);
}

export async function getProductList() {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
      hpp: products.hpp,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      isActive: products.isActive,
      createdAt: products.createdAt,
      createdByName: users.name,
    })
    .from(products)
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .leftJoin(users, eq(users.id, products.createdById))
    .orderBy(products.category, products.name);

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  }));
}

export type ProductRow = Awaited<ReturnType<typeof getProductList>>[number];

export async function productExists(id: string) {
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(eq(products.id, id))
    .limit(1);
  return Boolean(row);
}

/** Cek nama produk (case-insensitive) sudah dipakai produk lain. */
export async function isProductNameTaken(name: string, excludeId?: string) {
  const sameName = eq(sql`lower(${products.name})`, name.toLowerCase());
  const [row] = await db
    .select({ id: products.id })
    .from(products)
    .where(excludeId ? and(sameName, ne(products.id, excludeId)) : sameName)
    .limit(1);
  return Boolean(row);
}
