import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, users } from "@/db/schema";

/** Produk aktif untuk dropdown (buka shift, dsb.). */
export async function getProductOptions() {
  return db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
    })
    .from(products)
    .where(eq(products.isActive, true))
    .orderBy(products.category, products.name);
}

export async function getProductList() {
  const rows = await db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      sellPrice: products.sellPrice,
      hpp: products.hpp,
      isActive: products.isActive,
      createdAt: products.createdAt,
      createdByName: users.name,
    })
    .from(products)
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
