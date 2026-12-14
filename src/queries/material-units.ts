import { asc } from "drizzle-orm";
import { db } from "@/db";
import { materialUnits } from "@/db/schema";

/** Seluruh satuan barang, termasuk yang nonaktif (untuk halaman kelola). */
export async function listMaterialUnits() {
  return db
    .select({
      id: materialUnits.id,
      name: materialUnits.name,
      isActive: materialUnits.isActive,
    })
    .from(materialUnits)
    .orderBy(asc(materialUnits.name));
}

export type MaterialUnitRow = Awaited<
  ReturnType<typeof listMaterialUnits>
>[number];
