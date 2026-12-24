import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  productionBatchMaterials,
  productionBatches,
  productRecipes,
  products,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import {
  computeProductMovingAverageHpp,
  generateBatchCode,
  planFifoDeduction,
} from "@/lib/inventory";
import { jakartaDateKey } from "@/lib/format";
import type {
  productionBatchCreateSchema,
  productionBatchVoidSchema,
} from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type ProductionBatchInput = z.infer<typeof productionBatchCreateSchema>;
type ProductionBatchVoidInput = z.infer<typeof productionBatchVoidSchema>;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const BATCH_CODE_CONSTRAINT = "production_batches_batch_code_unique";
const BATCH_CODE_ATTEMPTS = 3;
const PG_INT_MAX = 2_147_483_647;

/** Tanggal `YYYY-MM-DD` menjadi tengah hari WIB agar tanggal tidak bergeser. */
function productionDateFrom(key?: string) {
  return key ? new Date(`${key}T12:00:00+07:00`) : new Date();
}

function batchSnapshot(
  row: {
    batchCode: string;
    productId: string;
    productionDate: Date;
    qtyProduced: number;
    qtyRejected: number;
    qtyRemaining: number;
    totalMaterialCost: number;
    unitHpp: number;
    note: string | null;
    status: string;
    voidedAt: Date | null;
    voidReason: string | null;
  },
  items: {
    rawMaterialId: string;
    rawMaterialName: string;
    usageUnit: string;
    qtyUsed: number;
    unitCostCents: number;
    totalCost: number;
  }[],
) {
  return {
    batchCode: row.batchCode,
    productId: row.productId,
    productionDate: row.productionDate.toISOString(),
    qtyProduced: row.qtyProduced,
    qtyRejected: row.qtyRejected,
    qtyRemaining: row.qtyRemaining,
    totalMaterialCost: row.totalMaterialCost,
    unitHpp: row.unitHpp,
    note: row.note,
    status: row.status,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    items,
  };
}

/**
 * Catat batch produksi harian dalam satu transaksi atomik: validasi produk,
 * potong stok bahan di dapur, tulis kartu stok, simpan batch + rincian bahan, lalu
 * perbarui Moving Average HPP produk bila bahan baku dipakai.
 *
 * `qtyRejected` hanya dicatat sebagai informasi kualitas; seluruh biaya bahan
 * dibebankan ke `qtyProduced` sehingga HPP layak jual mencerminkan reject.
 */
export async function createProductionBatch(
  input: ProductionBatchInput,
  actorId: string,
) {
  const materialIds = input.materials.map((item) => item.rawMaterialId);
  if (new Set(materialIds).size !== materialIds.length) {
    throw new ServiceError(
      "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu batch.",
      400,
      { materials: "Hapus bahan yang duplikat" },
    );
  }

  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({
        id: products.id,
        name: products.name,
        hpp: products.hpp,
        businessUnitId: products.businessUnitId,
        isActive: products.isActive,
      })
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update")
      .limit(1);

    if (!product) {
      throw new ServiceError("Produk tidak ditemukan.", 404, {
        productId: "Pilih produk yang valid",
      });
    }
    if (!product.isActive) {
      throw new ServiceError(
        "Produk sudah nonaktif dan tidak bisa diproduksi.",
        400,
        { productId: "Pilih produk aktif" },
      );
    }

    const [recipe] = await tx
      .select({ id: productRecipes.id })
      .from(productRecipes)
      .where(eq(productRecipes.productId, product.id))
      .limit(1);

    if (input.materials.length === 0 && recipe) {
      throw new ServiceError(
        "Produk ini sudah punya resep. Isi pemakaian bahan agar stok dapur akurat.",
        400,
        { materials: "Tambahkan minimal satu bahan sesuai resep" },
      );
    }

    const [kitchenRow] = await tx
      .select({
        qty: sql<number>`coalesce(sum(${productionBatches.qtyRemaining}), 0)`.mapWith(
          Number,
        ),
      })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.productId, product.id),
          eq(productionBatches.status, "ACTIVE"),
        ),
      );
    const existingKitchenQty = kitchenRow?.qty ?? 0;

    const sortedIds = [...new Set(materialIds)].sort();
    const materials =
      sortedIds.length > 0
        ? await tx
            .select({
              id: rawMaterials.id,
              name: rawMaterials.name,
              usageUnit: rawMaterials.usageUnit,
              kitchenStockQty: rawMaterials.kitchenStockQty,
              avgUnitCostCents: rawMaterials.avgUnitCostCents,
              isActive: rawMaterials.isActive,
              isComplete: rawMaterials.isComplete,
            })
            .from(rawMaterials)
            .where(inArray(rawMaterials.id, sortedIds))
            .orderBy(asc(rawMaterials.id))
            .for("update")
        : [];

    const materialById = new Map(
      materials.map((material) => [material.id, material]),
    );
    if (
      materials.length !== sortedIds.length ||
      materials.some((material) => !material.isActive || !material.isComplete)
    ) {
      throw new ServiceError(
        "Sebagian bahan baku tidak ditemukan, nonaktif, atau datanya belum lengkap.",
        400,
        { materials: "Periksa kembali bahan yang dipilih" },
      );
    }

    const lines = input.materials.map((item) => {
      const material = materialById.get(item.rawMaterialId)!;
      if (material.kitchenStockQty < item.qtyUsed) {
        throw new ServiceError(
          `Stok dapur ${material.name} tidak cukup. Tersedia ${material.kitchenStockQty} ${material.usageUnit}, kebutuhan ${item.qtyUsed} ${material.usageUnit}.`,
          400,
          { materials: `Kurangi pemakaian ${material.name} atau minta barang ke gudang` },
        );
      }

      const totalCost = Math.round(
        (item.qtyUsed * material.avgUnitCostCents) / 100,
      );
      if (totalCost > PG_INT_MAX) {
        throw new ServiceError(
          `Total biaya bahan ${material.name} melebihi batas sistem.`,
          400,
          { materials: "Perkecil jumlah pemakaian bahan" },
        );
      }

      return {
        rawMaterialId: material.id,
        rawMaterialName: material.name,
        usageUnit: material.usageUnit,
        qtyUsed: item.qtyUsed,
        unitCostCents: material.avgUnitCostCents,
        totalCost,
        newStockQty: material.kitchenStockQty - item.qtyUsed,
      };
    });

    const totalMaterialCost = lines.reduce(
      (total, line) => total + line.totalCost,
      0,
    );
    if (totalMaterialCost > PG_INT_MAX) {
      throw new ServiceError(
        "Total biaya bahan batch melebihi batas sistem.",
        400,
        { materials: "Perkecil jumlah pemakaian bahan" },
      );
    }

    const unitHpp =
      totalMaterialCost > 0
        ? Math.round(totalMaterialCost / input.qtyProduced)
        : product.hpp;
    const productionDate = productionDateFrom(input.productionDate);
    const productionDateKey = input.productionDate ?? jakartaDateKey();

    let batch;
    for (let attempt = 1; ; attempt += 1) {
      try {
        // Savepoint agar kode batch yang bentrok bisa dicoba ulang tanpa
        // membatalkan seluruh transaksi produksi.
        [batch] = await tx.transaction((savepoint) =>
          savepoint
            .insert(productionBatches)
            .values({
              batchCode: generateBatchCode(productionDateKey),
              productId: product.id,
              productionDate,
              qtyProduced: input.qtyProduced,
              qtyRejected: input.qtyRejected,
              qtyRemaining: input.qtyProduced,
              totalMaterialCost,
              unitHpp,
              note: input.note ?? null,
              createdById: actorId,
            })
            .returning(),
        );
        break;
      } catch (error) {
        if (
          attempt < BATCH_CODE_ATTEMPTS &&
          isUniqueViolation(error, BATCH_CODE_CONSTRAINT)
        ) {
          continue;
        }
        throw error;
      }
    }

    if (lines.length > 0) {
      await tx.insert(productionBatchMaterials).values(
        lines.map((line) => ({
          batchId: batch.id,
          rawMaterialId: line.rawMaterialId,
          qtyUsed: line.qtyUsed,
          unitCostCents: line.unitCostCents,
          totalCost: line.totalCost,
        })),
      );

      for (const line of lines) {
        await tx
          .update(rawMaterials)
          .set({ kitchenStockQty: line.newStockQty, updatedAt: new Date() })
          .where(eq(rawMaterials.id, line.rawMaterialId));

        await tx.insert(rawMaterialMovements).values({
          rawMaterialId: line.rawMaterialId,
          type: "PRODUCTION_USE",
          location: "KITCHEN",
          qtyDelta: -line.qtyUsed,
          balanceAfter: line.newStockQty,
          unitCostCents: line.unitCostCents,
          referenceType: "PRODUCTION_BATCH",
          referenceId: batch.id,
          note: `Produksi ${batch.batchCode}`,
          createdById: actorId,
        });
      }
    }

    let updatedHpp: number | null = null;
    if (totalMaterialCost > 0) {
      updatedHpp = computeProductMovingAverageHpp(
        existingKitchenQty,
        product.hpp,
        input.qtyProduced,
        totalMaterialCost,
      );
      await tx
        .update(products)
        .set({ hpp: updatedHpp, updatedAt: new Date() })
        .where(eq(products.id, product.id));
    }

    const items = lines.map((line) => ({
      rawMaterialId: line.rawMaterialId,
      rawMaterialName: line.rawMaterialName,
      usageUnit: line.usageUnit,
      qtyUsed: line.qtyUsed,
      unitCostCents: line.unitCostCents,
      totalCost: line.totalCost,
    }));

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.PRODUCTION_BATCH_CREATE,
        entityType: AUDIT_ENTITY_TYPES.PRODUCTION_BATCH,
        entityId: batch.id,
        reason: "Catat batch produksi harian",
        before: { hpp: product.hpp },
        after: {
          ...batchSnapshot(batch, items),
          productName: product.name,
          existingKitchenQty,
          updatedHpp,
        },
      },
      tx,
    );

    return {
      ...batch,
      items,
    };
  });
}

/**
 * Potong stok dapur FIFO untuk beberapa produk sekaligus (P06). Hasilnya urut
 * sesuai `requests`. Batch dikunci `FOR UPDATE` dan diambil dari yang tertua
 * (`productionDate`, lalu `createdAt`); urutan kunci yang sama di semua
 * transaksi mencegah deadlock. Bila stok kurang, sisa yang ada tetap dipotong
 * dan `shortfall` dikembalikan — alokasi ke cabang sengaja tidak diblokir agar
 * operasional outlet tidak macet.
 */
export async function deductKitchenStockFifo(
  tx: Transaction,
  requests: readonly { productId: string; qty: number }[],
) {
  const productIds = [
    ...new Set(
      requests.filter((item) => item.qty > 0).map((item) => item.productId),
    ),
  ];
  const batches =
    productIds.length > 0
      ? await tx
          .select({
            id: productionBatches.id,
            productId: productionBatches.productId,
            qtyRemaining: productionBatches.qtyRemaining,
          })
          .from(productionBatches)
          .where(
            and(
              inArray(productionBatches.productId, productIds),
              eq(productionBatches.status, "ACTIVE"),
              sql`${productionBatches.qtyRemaining} > 0`,
            ),
          )
          .orderBy(
            asc(productionBatches.productionDate),
            asc(productionBatches.createdAt),
            asc(productionBatches.id),
          )
          .for("update")
      : [];

  const batchesByProduct = new Map<string, typeof batches>();
  for (const batch of batches) {
    const list = batchesByProduct.get(batch.productId) ?? [];
    list.push(batch);
    batchesByProduct.set(batch.productId, list);
  }

  const deductedByBatch = new Map<string, number>();
  const plans = requests.map(({ productId, qty }) => {
    // Kurangi yang sudah diambil baris sebelumnya untuk produk yang sama.
    const available = (batchesByProduct.get(productId) ?? []).map((batch) => ({
      id: batch.id,
      qtyRemaining: batch.qtyRemaining - (deductedByBatch.get(batch.id) ?? 0),
    }));
    const plan = planFifoDeduction(available, qty);
    for (const deduction of plan.deductions) {
      deductedByBatch.set(
        deduction.batchId,
        (deductedByBatch.get(deduction.batchId) ?? 0) + deduction.qty,
      );
    }
    return plan;
  });

  if (deductedByBatch.size > 0) {
    const rows = [...deductedByBatch].map(
      ([batchId, qty]) => sql`(${batchId}::uuid, ${qty}::int)`,
    );
    await tx.execute(sql`
      update production_batches
      set qty_remaining = production_batches.qty_remaining - taken.qty,
          updated_at = now()
      from (values ${sql.join(rows, sql`, `)}) as taken(id, qty)
      where production_batches.id = taken.id
    `);
  }

  return plans;
}

/**
 * Kembalikan qty ke batch dapur saat alokasi PENDING dibatalkan (P06).
 * Batch VOID / tidak ditemukan dilewati; qty tidak pernah melebihi
 * `qtyProduced` agar stok tidak fiktif.
 */
export async function restoreKitchenBatchQty(
  tx: Transaction,
  batchId: string,
  qtyToRestore: number,
) {
  const qty = Math.max(0, Math.round(Number(qtyToRestore) || 0));
  if (qty <= 0) return null;

  const [batch] = await tx
    .select({
      id: productionBatches.id,
      status: productionBatches.status,
      qtyProduced: productionBatches.qtyProduced,
      qtyRemaining: productionBatches.qtyRemaining,
    })
    .from(productionBatches)
    .where(eq(productionBatches.id, batchId))
    .for("update")
    .limit(1);

  if (!batch || batch.status !== "ACTIVE") return null;

  const nextQtyRemaining = Math.min(
    batch.qtyProduced,
    batch.qtyRemaining + qty,
  );

  const [updated] = await tx
    .update(productionBatches)
    .set({ qtyRemaining: nextQtyRemaining, updatedAt: new Date() })
    .where(eq(productionBatches.id, batchId))
    .returning({
      id: productionBatches.id,
      batchCode: productionBatches.batchCode,
      qtyProduced: productionBatches.qtyProduced,
      qtyRemaining: productionBatches.qtyRemaining,
    });

  return {
    ...updated,
    previousQtyRemaining: batch.qtyRemaining,
    addedQty: nextQtyRemaining - batch.qtyRemaining,
  };
}

/**
 * Batalkan batch produksi (ACTIVE → VOID) selama stoknya belum tersentuh
 * distribusi: kembalikan seluruh bahan ke stok, catat jurnal pembalik, dan
 * simpan alasan pada batch + audit log.
 */
export async function voidProductionBatch(
  id: string,
  input: ProductionBatchVoidInput,
  actorId: string,
) {
  const voidReason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(eq(productionBatches.id, id))
      .for("update")
      .limit(1);

    if (!batch) {
      throw new ServiceError("Batch produksi tidak ditemukan.", 404);
    }
    if (batch.status === "VOID") {
      throw new ServiceError("Batch produksi sudah dibatalkan.", 409, {
        reason: "Batch ini sudah berstatus VOID",
      });
    }
    if (batch.qtyRemaining < batch.qtyProduced) {
      throw new ServiceError(
        "Sebagian stok batch sudah didistribusikan ke cabang dan tidak bisa dibatalkan.",
        409,
        {
          reason:
            "Stok batch sudah terpakai distribusi. Koreksi lewat penyesuaian stok bila perlu.",
        },
      );
    }

    const items = await tx
      .select({
        rawMaterialId: productionBatchMaterials.rawMaterialId,
        rawMaterialName: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        qtyUsed: productionBatchMaterials.qtyUsed,
        unitCostCents: productionBatchMaterials.unitCostCents,
        totalCost: productionBatchMaterials.totalCost,
      })
      .from(productionBatchMaterials)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, productionBatchMaterials.rawMaterialId),
      )
      .where(eq(productionBatchMaterials.batchId, id))
      .orderBy(asc(productionBatchMaterials.rawMaterialId));

    const materialIds = [
      ...new Set(items.map((item) => item.rawMaterialId)),
    ].sort();
    const materials =
      materialIds.length > 0
        ? await tx
            .select({
              id: rawMaterials.id,
              kitchenStockQty: rawMaterials.kitchenStockQty,
            })
            .from(rawMaterials)
            .where(inArray(rawMaterials.id, materialIds))
            .orderBy(asc(rawMaterials.id))
            .for("update")
        : [];
    const materialById = new Map(
      materials.map((material) => [material.id, material]),
    );

    for (const item of items) {
      const material = materialById.get(item.rawMaterialId);
      if (!material) {
        throw new ServiceError(
          `Bahan ${item.rawMaterialName} tidak ditemukan untuk pembalikan stok.`,
          409,
        );
      }
      const balanceAfter = material.kitchenStockQty + item.qtyUsed;

      await tx
        .update(rawMaterials)
        .set({ kitchenStockQty: balanceAfter, updatedAt: new Date() })
        .where(eq(rawMaterials.id, item.rawMaterialId));

      await tx.insert(rawMaterialMovements).values({
        rawMaterialId: item.rawMaterialId,
        type: "PRODUCTION_VOID",
        location: "KITCHEN",
        qtyDelta: item.qtyUsed,
        balanceAfter,
        unitCostCents: item.unitCostCents,
        referenceType: "PRODUCTION_BATCH",
        referenceId: id,
        note: voidReason,
        createdById: actorId,
      });
    }

    const voidedAt = new Date();
    const [voided] = await tx
      .update(productionBatches)
      .set({
        status: "VOID",
        qtyRemaining: 0,
        voidedAt,
        voidedById: actorId,
        voidReason,
        updatedAt: voidedAt,
      })
      .where(eq(productionBatches.id, id))
      .returning();

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.PRODUCTION_BATCH_VOID,
        entityType: AUDIT_ENTITY_TYPES.PRODUCTION_BATCH,
        entityId: id,
        reason: voidReason,
        before: batchSnapshot(batch, items),
        after: batchSnapshot(voided, items),
      },
      tx,
    );

    return voided;
  });
}
