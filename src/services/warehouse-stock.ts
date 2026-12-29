import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { rawMaterialMovements, rawMaterials } from "@/db/schema";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type WarehouseMaterialRow = {
  id: string;
  name: string;
  category: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  businessUnitId: string | null;
  usedIn: string;
  isActive: boolean;
  isComplete: boolean;
  stockQty: number;
  avgUnitCostCents: number;
};

/** Kunci baris bahan gudang dengan urutan id agar semua alur bebas deadlock. */
export async function lockWarehouseMaterials(
  tx: Transaction,
  ids: string[],
) {
  const uniqueIds = [...new Set(ids)].sort();
  const rows =
    uniqueIds.length === 0
      ? []
      : await tx
          .select({
            id: rawMaterials.id,
            name: rawMaterials.name,
            category: rawMaterials.category,
            purchaseUnit: rawMaterials.purchaseUnit,
            usageUnit: rawMaterials.usageUnit,
            conversionFactor: rawMaterials.conversionFactor,
            businessUnitId: rawMaterials.businessUnitId,
            usedIn: rawMaterials.usedIn,
            isActive: rawMaterials.isActive,
            isComplete: rawMaterials.isComplete,
            stockQty: rawMaterials.stockQty,
            avgUnitCostCents: rawMaterials.avgUnitCostCents,
          })
          .from(rawMaterials)
          .where(inArray(rawMaterials.id, uniqueIds))
          .orderBy(asc(rawMaterials.id))
          .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

/**
 * Ubah stok gudang bahan baku beserta kartu stoknya. `qtyDelta` negatif
 * berarti keluar ke gerobak; saldo boleh minus bila barangnya ada tetapi belum
 * dicatat.
 */
export async function moveWarehouseMaterial(
  tx: Transaction,
  input: {
    material: Pick<
      WarehouseMaterialRow,
      "id" | "stockQty" | "avgUnitCostCents"
    >;
    qtyDelta: number;
    unitCostCents?: number;
    referenceType: string;
    referenceId: string;
    note: string;
    actorId: string | null;
  },
) {
  if (input.qtyDelta === 0) return;
  const balanceAfter = input.material.stockQty + input.qtyDelta;
  const unitCostCents =
    input.unitCostCents ?? input.material.avgUnitCostCents;
  await tx
    .update(rawMaterials)
    .set({ stockQty: balanceAfter, updatedAt: new Date() })
    .where(eq(rawMaterials.id, input.material.id));
  await tx.insert(rawMaterialMovements).values({
    rawMaterialId: input.material.id,
    type: input.qtyDelta < 0 ? "OUTLET_SEND" : "OUTLET_VOID",
    location: "WAREHOUSE",
    qtyDelta: input.qtyDelta,
    balanceAfter,
    unitCostCents,
    referenceType: input.referenceType,
    referenceId: input.referenceId,
    note: input.note,
    createdById: input.actorId,
  });
}
