import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { products, transactionItems, transactions } from "@/db/schema";
import { jakartaDateKey, jakartaRange } from "@/lib/format";
import { addDays } from "@/lib/report-filters";

type SoldRow = {
  productId: string | null;
  productName: string;
  quantity: number;
};

function productKey(row: { productId: string | null; productName: string }) {
  return row.productId ?? `name:${row.productName}`;
}

/** Katalog produk aktif untuk ruang produksi (tanpa HPP/harga modal). */
export async function getActiveProductionProducts() {
  return db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      isActive: products.isActive,
    })
    .from(products)
    .where(eq(products.isActive, true))
    .orderBy(products.category, products.name);
}

async function getSoldByProduct(fromKey: string, toKey: string) {
  const { from, to } = jakartaRange(fromKey, toKey);
  return db
    .select({
      productId: transactionItems.productId,
      productName: transactionItems.productName,
      quantity:
        sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
          Number,
        ),
    })
    .from(transactionItems)
    .innerJoin(transactions, eq(transactions.id, transactionItems.transactionId))
    .where(
      and(
        eq(transactions.status, "COMPLETED"),
        gte(transactions.createdAt, from),
        lte(transactions.createdAt, to),
      ),
    )
    .groupBy(transactionItems.productId, transactionItems.productName)
    .orderBy(sql`coalesce(sum(${transactionItems.quantity}), 0) desc`);
}

/**
 * Ringkasan read-only untuk `/produksi`: katalog aktif dan jumlah produk
 * terjual hari ini & 7 hari terakhir. Tidak menyertakan nominal uang, HPP,
 * atau margin agar aman untuk `STAFF_PRODUKSI`.
 */
export async function getProductionOverview() {
  const today = jakartaDateKey();
  const weekStart = addDays(today, -6);

  const [catalog, todayRows, weekRows] = await Promise.all([
    getActiveProductionProducts(),
    getSoldByProduct(today, today),
    getSoldByProduct(weekStart, today),
  ]);

  const todayByKey = new Map(todayRows.map((row) => [productKey(row), row]));

  const soldRows = weekRows.map((row) => ({
    ...row,
    key: productKey(row),
    todayQty: todayByKey.get(productKey(row))?.quantity ?? 0,
    weekQty: row.quantity,
  }));

  return {
    today,
    weekStart,
    catalog,
    sold: soldRows as (SoldRow & {
      key: string;
      todayQty: number;
      weekQty: number;
    })[],
    totals: {
      productsActive: catalog.length,
      itemsSoldToday: todayRows.reduce((sum, row) => sum + row.quantity, 0),
      itemsSoldWeek: weekRows.reduce((sum, row) => sum + row.quantity, 0),
    },
  };
}

export type ProductionOverview = Awaited<
  ReturnType<typeof getProductionOverview>
>;
