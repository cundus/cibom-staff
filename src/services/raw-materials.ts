import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  businessUnits,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import type {
  rawMaterialAdjustSchema,
  rawMaterialSchema,
  rawMaterialUpdateSchema,
} from "@/lib/validation";
import { isRawMaterialNameTaken } from "@/queries/raw-materials";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type RawMaterialInput = z.infer<typeof rawMaterialSchema>;
type RawMaterialUpdateInput = z.infer<typeof rawMaterialUpdateSchema>;
type RawMaterialAdjustInput = z.infer<typeof rawMaterialAdjustSchema>;

const NAME_TAKEN = "Nama bahan baku sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Pastikan unit usaha yang dipilih ada; `null` berarti bahan bersama. */
async function validateBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | null | undefined,
) {
  if (!businessUnitId) return null;
  const [unit] = await executor
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(eq(businessUnits.id, businessUnitId))
    .limit(1);
  if (!unit) {
    throw new ServiceError("Unit usaha tidak ditemukan.", 400, {
      businessUnitId: "Pilih unit usaha yang valid",
    });
  }
  return unit.id;
}

const RETURNING = {
  id: rawMaterials.id,
  name: rawMaterials.name,
  category: rawMaterials.category,
  businessUnitId: rawMaterials.businessUnitId,
  purchaseUnit: rawMaterials.purchaseUnit,
  usageUnit: rawMaterials.usageUnit,
  conversionFactor: rawMaterials.conversionFactor,
  stockQty: rawMaterials.stockQty,
  minStockQty: rawMaterials.minStockQty,
  avgUnitCostCents: rawMaterials.avgUnitCostCents,
  isActive: rawMaterials.isActive,
};

/** Tambah bahan baku baru ke master dapur. */
export async function createRawMaterial(
  input: RawMaterialInput,
  actorId: string,
) {
  if (await isRawMaterialNameTaken(input.name)) throw nameTaken();

  return db.transaction(async (tx) => {
    const businessUnitId = await validateBusinessUnit(
      tx,
      input.businessUnitId,
    );

    const [material] = await onUniqueViolation(
      () =>
        tx
          .insert(rawMaterials)
          .values({
            name: input.name,
            category: input.category,
            businessUnitId,
            purchaseUnit: input.purchaseUnit,
            usageUnit: input.usageUnit,
            conversionFactor: input.conversionFactor,
            stockQty: 0,
            minStockQty: input.minStockQty,
            avgUnitCostCents: input.avgUnitCostCents,
            createdById: actorId,
          })
          .returning(RETURNING),
      nameTaken,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_CREATE,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL,
        entityId: material.id,
        reason: "Tambah bahan baku baru",
        before: {},
        after: {
          name: material.name,
          category: material.category,
          businessUnitId: material.businessUnitId,
          purchaseUnit: material.purchaseUnit,
          usageUnit: material.usageUnit,
          conversionFactor: material.conversionFactor,
          stockQty: material.stockQty,
          minStockQty: material.minStockQty,
          avgUnitCostCents: material.avgUnitCostCents,
          isActive: material.isActive,
        },
      },
      tx,
    );

    return material;
  });
}

export async function updateRawMaterial(
  id: string,
  input: RawMaterialUpdateInput,
  actorId: string,
) {
  if (await isRawMaterialNameTaken(input.name, id)) throw nameTaken();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: rawMaterials.name,
        category: rawMaterials.category,
        businessUnitId: rawMaterials.businessUnitId,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        conversionFactor: rawMaterials.conversionFactor,
        stockQty: rawMaterials.stockQty,
        minStockQty: rawMaterials.minStockQty,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
        isActive: rawMaterials.isActive,
      })
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Bahan baku tidak ditemukan.", 404);
    }

    // Field yang tidak dikirim mempertahankan unit usaha lama; `null` eksplisit
    // berarti bahan bersama lintas unit usaha.
    const businessUnitId =
      input.businessUnitId === undefined
        ? existing.businessUnitId
        : await validateBusinessUnit(tx, input.businessUnitId);

    const [material] = await onUniqueViolation(
      () =>
        tx
          .update(rawMaterials)
          .set({
            name: input.name,
            category: input.category,
            businessUnitId,
            purchaseUnit: input.purchaseUnit,
            usageUnit: input.usageUnit,
            conversionFactor: input.conversionFactor,
            minStockQty: input.minStockQty,
            avgUnitCostCents: input.avgUnitCostCents,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(rawMaterials.id, id))
          .returning(RETURNING),
      nameTaken,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL,
        entityId: id,
        reason: "Ubah data bahan baku",
        before: existing,
        after: {
          name: material.name,
          category: material.category,
          businessUnitId: material.businessUnitId,
          purchaseUnit: material.purchaseUnit,
          usageUnit: material.usageUnit,
          conversionFactor: material.conversionFactor,
          minStockQty: material.minStockQty,
          avgUnitCostCents: material.avgUnitCostCents,
          isActive: material.isActive,
        },
      },
      tx,
    );

    return material;
  });
}

/**
 * Stock opname / penyesuaian stok fisik. Mengunci baris bahan, menghitung
 * selisih, lalu mencatat mutasi `ADJUSTMENT` + audit dalam satu transaksi.
 */
export async function adjustRawMaterialStock(
  id: string,
  input: RawMaterialAdjustInput,
  actorId: string,
) {
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new ServiceError("Alasan minimal 5 karakter.", 400, {
      reason: "Tulis alasan minimal 5 karakter",
    });
  }

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        id: rawMaterials.id,
        name: rawMaterials.name,
        stockQty: rawMaterials.stockQty,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
      })
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Bahan baku tidak ditemukan.", 404);
    }

    const qtyDelta = input.newStockQty - existing.stockQty;
    if (qtyDelta === 0) {
      throw new ServiceError(
        "Stok fisik sama dengan stok sistem, tidak ada yang disesuaikan.",
        400,
        { newStockQty: "Isi angka stok fisik yang berbeda" },
      );
    }

    const [material] = await tx
      .update(rawMaterials)
      .set({ stockQty: input.newStockQty, updatedAt: new Date() })
      .where(eq(rawMaterials.id, id))
      .returning(RETURNING);

    await tx.insert(rawMaterialMovements).values({
      rawMaterialId: id,
      type: "ADJUSTMENT",
      qtyDelta,
      balanceAfter: input.newStockQty,
      unitCostCents: existing.avgUnitCostCents,
      referenceType: "MANUAL_ADJUSTMENT",
      referenceId: id,
      note: reason,
      createdById: actorId,
    });

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_ADJUST,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL,
        entityId: id,
        reason,
        before: { stockQty: existing.stockQty },
        after: {
          stockQty: material.stockQty,
          qtyDelta,
        },
      },
      tx,
    );

    return material;
  });
}
