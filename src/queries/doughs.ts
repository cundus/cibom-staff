import { asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  doughBatches,
  doughMaterials,
  doughProducts,
  doughs,
  productionBatches,
  products,
  rawMaterials,
} from "@/db/schema";

export type DoughRow = {
  id: string;
  name: string;
  notes: string | null;
  isActive: boolean;
  materials: { id: string; name: string }[];
  products: { id: string; name: string }[];
};

/** Adonan beserta bahan dan menu aktifnya; tanpa nominal biaya. */
export async function listDoughs({ onlyActive = false } = {}): Promise<
  DoughRow[]
> {
  const [rows, materialRows, productRows] = await Promise.all([
    db
      .select({
        id: doughs.id,
        name: doughs.name,
        notes: doughs.notes,
        isActive: doughs.isActive,
      })
      .from(doughs)
      .where(onlyActive ? eq(doughs.isActive, true) : undefined)
      .orderBy(desc(doughs.isActive), asc(doughs.name)),
    db
      .select({
        doughId: doughMaterials.doughId,
        id: rawMaterials.id,
        name: rawMaterials.name,
      })
      .from(doughMaterials)
      .innerJoin(rawMaterials, eq(rawMaterials.id, doughMaterials.rawMaterialId))
      .where(eq(rawMaterials.isActive, true))
      // Bahan utama (aci, terigu) dulu, lalu bumbu.
      .orderBy(asc(rawMaterials.category), asc(rawMaterials.name)),
    db
      .select({
        doughId: doughProducts.doughId,
        id: products.id,
        name: products.name,
      })
      .from(doughProducts)
      .innerJoin(products, eq(products.id, doughProducts.productId))
      .where(eq(products.isActive, true))
      .orderBy(asc(products.name)),
  ]);

  return rows.map((row) => ({
    ...row,
    materials: materialRows
      .filter((item) => item.doughId === row.id)
      .map(({ id, name }) => ({ id, name })),
    products: productRows
      .filter((item) => item.doughId === row.id)
      .map(({ id, name }) => ({ id, name })),
  }));
}

export type DoughResult = {
  doughId: string;
  productionDate: string;
  portions: number;
  totalCost: number;
};

/** Pembuatan terakhir tiap adonan yang tidak dibatalkan, beserta biayanya. */
export async function listLatestDoughResults(): Promise<DoughResult[]> {
  const producedAt = sql`max(${productionBatches.productionDate})`;
  const rows = await db
    .selectDistinctOn([doughBatches.doughId], {
      doughId: doughBatches.doughId,
      productionDate: sql<Date | string>`${producedAt}`,
      portions: sql<number>`sum(${productionBatches.qtyProduced})::int`,
      totalCost:
        sql<number>`sum(${productionBatches.totalMaterialCost})`.mapWith(
          Number,
        ),
    })
    .from(doughBatches)
    .innerJoin(
      productionBatches,
      eq(productionBatches.doughBatchId, doughBatches.id),
    )
    .where(eq(productionBatches.status, "ACTIVE"))
    .groupBy(doughBatches.id)
    .orderBy(
      doughBatches.doughId,
      desc(producedAt),
      desc(doughBatches.createdAt),
    );
  return rows.map((row) => ({
    ...row,
    productionDate: new Date(row.productionDate).toISOString(),
  }));
}
