import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  businessUnits,
  productRecipeItems,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import { isRawMaterialComplete } from "@/lib/inventory";
import type {
  rawMaterialAdjustSchema,
  rawMaterialSchema,
  rawMaterialStockSettingsSchema,
  rawMaterialUpdateSchema,
} from "@/lib/validation";
import { isRawMaterialNameTaken } from "@/queries/raw-materials";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";
import { assertMaterialUnitsActive } from "./material-units";

type RawMaterialInput = z.infer<typeof rawMaterialSchema>;
type RawMaterialUpdateInput = z.infer<typeof rawMaterialUpdateSchema>;
type RawMaterialStockSettingsInput = z.infer<
  typeof rawMaterialStockSettingsSchema
>;
type RawMaterialAdjustInput = z.infer<typeof rawMaterialAdjustSchema>;

const NAME_TAKEN = "Nama bahan baku sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

const UNIT_LOCKED =
  "Satuan dan isi sudah terkunci karena barang ini punya riwayat stok. Daftarkan ukuran lain sebagai barang baru.";
const USAGE_UNIT_LOCKED =
  "Satuan hitung sudah dipakai di resep dan tidak bisa diubah.";

/**
 * Satuan & isi dikunci setelah ada mutasi stok, dan satuan hitung dikunci bila
 * dipakai resep: mengubahnya membuat stok, harga, dan takaran lama salah arti.
 */
async function assertUnitsChangeAllowed(
  executor: DbExecutor,
  id: string,
  existing: {
    purchaseUnit: string;
    usageUnit: string;
    conversionFactor: number;
    stockQty: number;
    kitchenStockQty: number;
  },
  next: { purchaseUnit: string; usageUnit: string; conversionFactor: number },
) {
  const usageChanged = next.usageUnit !== existing.usageUnit;
  if (
    !usageChanged &&
    next.purchaseUnit === existing.purchaseUnit &&
    next.conversionFactor === existing.conversionFactor
  ) {
    return;
  }

  const [movement] = await executor
    .select({ id: rawMaterialMovements.id })
    .from(rawMaterialMovements)
    .where(eq(rawMaterialMovements.rawMaterialId, id))
    .limit(1);
  if (movement || existing.stockQty > 0 || existing.kitchenStockQty > 0) {
    throw new ServiceError(UNIT_LOCKED, 409, { conversionFactor: UNIT_LOCKED });
  }

  if (!usageChanged) return;
  const [recipeItem] = await executor
    .select({ id: productRecipeItems.id })
    .from(productRecipeItems)
    .where(eq(productRecipeItems.rawMaterialId, id))
    .limit(1);
  if (recipeItem) {
    throw new ServiceError(USAGE_UNIT_LOCKED, 409, {
      usageUnit: USAGE_UNIT_LOCKED,
    });
  }
}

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
  usedIn: rawMaterials.usedIn,
  isComplete: rawMaterials.isComplete,
  businessUnitId: rawMaterials.businessUnitId,
  purchaseUnit: rawMaterials.purchaseUnit,
  usageUnit: rawMaterials.usageUnit,
  conversionFactor: rawMaterials.conversionFactor,
  stockQty: rawMaterials.stockQty,
  kitchenStockQty: rawMaterials.kitchenStockQty,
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
    await assertMaterialUnitsActive(tx, {
      purchaseUnit: input.purchaseUnit,
      usageUnit: input.usageUnit,
    });

    const [material] = await onUniqueViolation(
      () =>
        tx
          .insert(rawMaterials)
          .values({
            name: input.name,
            category: input.category,
            usedIn: input.usedIn,
            isComplete: isRawMaterialComplete(input),
            businessUnitId,
            purchaseUnit: input.purchaseUnit,
            usageUnit: input.usageUnit,
            conversionFactor: input.conversionFactor ?? 1,
            stockQty: 0,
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
          usedIn: material.usedIn,
          isComplete: material.isComplete,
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
        usedIn: rawMaterials.usedIn,
        isComplete: rawMaterials.isComplete,
        businessUnitId: rawMaterials.businessUnitId,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        conversionFactor: rawMaterials.conversionFactor,
        stockQty: rawMaterials.stockQty,
        kitchenStockQty: rawMaterials.kitchenStockQty,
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

    // Satuan lama yang sudah nonaktif tetap boleh dipertahankan.
    await assertMaterialUnitsActive(tx, {
      purchaseUnit:
        input.purchaseUnit === existing.purchaseUnit
          ? undefined
          : input.purchaseUnit,
      usageUnit:
        input.usageUnit === existing.usageUnit ? undefined : input.usageUnit,
    });
    await assertUnitsChangeAllowed(tx, id, existing, {
      purchaseUnit: input.purchaseUnit,
      usageUnit: input.usageUnit,
      conversionFactor: input.conversionFactor ?? 1,
    });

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
            usedIn: input.usedIn,
            isComplete: isRawMaterialComplete(input),
            businessUnitId,
            purchaseUnit: input.purchaseUnit,
            usageUnit: input.usageUnit,
            conversionFactor: input.conversionFactor ?? 1,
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
          usedIn: material.usedIn,
          isComplete: material.isComplete,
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

/** Atur batas stok minimum dan harga rata-rata; jumlah stok tidak berubah. */
export async function updateRawMaterialStockSettings(
  id: string,
  input: RawMaterialStockSettingsInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: rawMaterials.name,
        isComplete: rawMaterials.isComplete,
        minStockQty: rawMaterials.minStockQty,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
      })
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id))
      .for("update")
      .limit(1);
    if (!existing) throw new ServiceError("Barang tidak ditemukan.", 404);
    if (!existing.isComplete) {
      throw new ServiceError(
        `Lengkapi satuan dan isi ${existing.name} di Data barang dulu.`,
        409,
      );
    }

    const [material] = await tx
      .update(rawMaterials)
      .set({
        minStockQty: input.minStockQty,
        avgUnitCostCents: input.avgUnitCostCents,
        updatedAt: new Date(),
      })
      .where(eq(rawMaterials.id, id))
      .returning(RETURNING);

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL,
        entityId: id,
        reason: "Ubah pengaturan stok barang",
        before: {
          minStockQty: existing.minStockQty,
          avgUnitCostCents: existing.avgUnitCostCents,
        },
        after: {
          minStockQty: material.minStockQty,
          avgUnitCostCents: material.avgUnitCostCents,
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
        kitchenStockQty: rawMaterials.kitchenStockQty,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
        isComplete: rawMaterials.isComplete,
      })
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Bahan baku tidak ditemukan.", 404);
    }

    if (!existing.isComplete) {
      throw new ServiceError(
        `Lengkapi satuan dan isi ${existing.name} dulu sebelum mengisi stok.`,
        409,
      );
    }

    const inKitchen = input.location === "KITCHEN";
    const previousQty = inKitchen
      ? existing.kitchenStockQty
      : existing.stockQty;
    const qtyDelta = input.newStockQty - previousQty;
    if (qtyDelta === 0) {
      throw new ServiceError(
        "Stok fisik sama dengan stok sistem, tidak ada yang disesuaikan.",
        400,
        { newStockQty: "Isi angka stok fisik yang berbeda" },
      );
    }

    const [material] = await tx
      .update(rawMaterials)
      .set({
        ...(inKitchen
          ? { kitchenStockQty: input.newStockQty }
          : { stockQty: input.newStockQty }),
        updatedAt: new Date(),
      })
      .where(eq(rawMaterials.id, id))
      .returning(RETURNING);

    await tx.insert(rawMaterialMovements).values({
      rawMaterialId: id,
      type: "ADJUSTMENT",
      location: input.location,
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
        before: {
          location: input.location,
          stockQty: existing.stockQty,
          kitchenStockQty: existing.kitchenStockQty,
        },
        after: {
          location: input.location,
          stockQty: material.stockQty,
          kitchenStockQty: material.kitchenStockQty,
          qtyDelta,
        },
      },
      tx,
    );

    return material;
  });
}
