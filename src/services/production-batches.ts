import { and, asc, desc, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  auditLogs,
  doughBatches,
  doughProducts,
  doughs,
  productionBatchMaterials,
  productionBatches,
  products,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import {
  computeProductMovingAverageHpp,
  generateBatchCode,
  planFifoDeduction,
  replayProductHpp,
  splitByWeight,
} from "@/lib/inventory";
import { jakartaDateKey } from "@/lib/format";
import type {
  doughBatchCreateSchema,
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
type DoughBatchInput = z.infer<typeof doughBatchCreateSchema>;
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
    doughBatchId: string | null;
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
    doughBatchId: row.doughBatchId,
    items,
  };
}

/**
 * Catat batch produksi harian dalam satu transaksi atomik: validasi produk,
 * potong stok bahan di gudang, tulis kartu stok, simpan batch + rincian bahan, lalu
 * perbarui Moving Average HPP produk bila bahan baku dipakai.
 *
 * `qtyRejected` hanya dicatat sebagai informasi kualitas; seluruh biaya bahan
 * dibebankan ke `qtyProduced` sehingga HPP layak jual mencerminkan reject.
 */
export async function createProductionBatch(
  input: ProductionBatchInput,
  actorId: string,
) {
  return db.transaction((tx) => insertProductionBatch(tx, input, actorId));
}

async function insertProductionBatch(
  tx: Transaction,
  input: ProductionBatchInput,
  actorId: string,
  doughBatchId: string | null = null,
) {
  const materialIds = input.materials.map((item) => item.rawMaterialId);
  if (new Set(materialIds).size !== materialIds.length) {
    throw new ServiceError(
      "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu batch.",
      400,
      { materials: "Hapus bahan yang duplikat" },
    );
  }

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
            stockQty: rawMaterials.stockQty,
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
      // Boleh minus: barangnya ada, hanya belum dicatat.
      newStockQty: material.stockQty - item.qtyUsed,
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
            doughBatchId,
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
        .set({ stockQty: line.newStockQty, updatedAt: new Date() })
        .where(eq(rawMaterials.id, line.rawMaterialId));

      await tx.insert(rawMaterialMovements).values({
        rawMaterialId: line.rawMaterialId,
        type: "PRODUCTION_USE",
        location: "WAREHOUSE",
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
}

/**
 * Catat satu adonan yang dibagi menjadi beberapa menu. Tiap menu menjadi batch
 * produksi sendiri sehingga FIFO, alokasi, dan retur berjalan seperti biasa;
 * bahan dibagi menurut jumlah porsi layak jual karena berat porsinya sama.
 */
export async function createDoughBatch(input: DoughBatchInput, actorId: string) {
  return db.transaction(async (tx) => {
    const [dough] = await tx
      .select({ id: doughs.id, name: doughs.name, isActive: doughs.isActive })
      .from(doughs)
      .where(eq(doughs.id, input.doughId))
      .for("share")
      .limit(1);
    if (!dough || !dough.isActive) {
      throw new ServiceError("Adonan tidak ditemukan atau nonaktif.", 404, {
        doughId: "Pilih adonan aktif",
      });
    }

    const outputs = [...input.outputs].sort((a, b) =>
      a.productId < b.productId ? -1 : 1,
    );
    const productIds = outputs.map((output) => output.productId);
    const allowed = await tx
      .select({ productId: doughProducts.productId })
      .from(doughProducts)
      .where(
        and(
          eq(doughProducts.doughId, dough.id),
          inArray(doughProducts.productId, productIds),
        ),
      );
    if (allowed.length !== productIds.length) {
      throw new ServiceError(
        `Sebagian menu bukan hasil ${dough.name}. Muat ulang halaman lalu coba lagi.`,
        409,
        { outputs: "Periksa menu hasil adonan" },
      );
    }

    // Kunci semua produk lalu semua bahan lebih dulu, dengan urutan yang sama
    // seperti pencatatan biasa, agar dua pencatatan tidak saling menunggu.
    await tx
      .select({ id: products.id })
      .from(products)
      .where(inArray(products.id, productIds))
      .orderBy(asc(products.id))
      .for("update");
    await tx
      .select({ id: rawMaterials.id })
      .from(rawMaterials)
      .where(
        inArray(
          rawMaterials.id,
          input.materials.map((item) => item.rawMaterialId),
        ),
      )
      .orderBy(asc(rawMaterials.id))
      .for("update");

    const [doughBatch] = await tx
      .insert(doughBatches)
      .values({
        doughId: dough.id,
        createdById: actorId,
      })
      .returning();

    const portions = outputs.map((output) => output.qtyProduced);
    const shares = input.materials.map((item) => ({
      rawMaterialId: item.rawMaterialId,
      parts: splitByWeight(item.qtyUsed, portions),
    }));

    const batches = [];
    for (const [index, output] of outputs.entries()) {
      batches.push(
        await insertProductionBatch(
          tx,
          {
            productId: output.productId,
            productionDate: input.productionDate,
            qtyProduced: output.qtyProduced,
            qtyRejected: output.qtyRejected,
            note: input.note,
            materials: shares
              .map((share) => ({
                rawMaterialId: share.rawMaterialId,
                qtyUsed: share.parts[index],
              }))
              .filter((item) => item.qtyUsed > 0),
          },
          actorId,
          doughBatch.id,
        ),
      );
    }

    return { ...doughBatch, batches };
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
 * HPP produk setelah ada batch yang dibatalkan. Dihitung ulang sejak HPP
 * terakhir diisi manual, memakai stok dapur yang tersimpan di audit log.
 * `null` bila catatannya tidak lengkap; HPP lama lalu dibiarkan.
 */
async function recalculateProductHpp(tx: Transaction, productId: string) {
  const [manual] = await tx
    .select({
      hpp: sql<number>`(${auditLogs.after}->>'hpp')::int`.mapWith(Number),
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.entityType, AUDIT_ENTITY_TYPES.PRODUCT),
        eq(auditLogs.entityId, productId),
        eq(auditLogs.action, AUDIT_ACTIONS.PRODUCT_UPDATE),
        sql`${auditLogs.before}->>'hpp' <> ${auditLogs.after}->>'hpp'`,
      ),
    )
    .orderBy(desc(auditLogs.createdAt))
    .limit(1);

  const rows = await tx
    .select({
      qtyProduced: productionBatches.qtyProduced,
      totalMaterialCost: productionBatches.totalMaterialCost,
      createdAt: productionBatches.createdAt,
      voidedAt: productionBatches.voidedAt,
      hppBefore: sql<number | null>`(${auditLogs.before}->>'hpp')::int`,
      existingQty: sql<
        number | null
      >`(${auditLogs.after}->>'existingKitchenQty')::int`,
    })
    .from(productionBatches)
    .leftJoin(
      auditLogs,
      and(
        eq(auditLogs.entityType, AUDIT_ENTITY_TYPES.PRODUCTION_BATCH),
        eq(auditLogs.entityId, sql`${productionBatches.id}::text`),
        eq(auditLogs.action, AUDIT_ACTIONS.PRODUCTION_BATCH_CREATE),
      ),
    )
    .where(
      and(
        eq(productionBatches.productId, productId),
        or(
          gt(productionBatches.totalMaterialCost, 0),
          eq(productionBatches.status, "VOID"),
        ),
      ),
    )
    .orderBy(asc(productionBatches.createdAt));

  const costed = rows.filter(
    (row) =>
      row.totalMaterialCost > 0 &&
      (!manual || row.createdAt > manual.createdAt),
  );
  const base = manual?.hpp ?? costed[0]?.hppBefore ?? null;
  if (
    base === null ||
    costed.some((row) => row.voidedAt === null && row.existingQty === null)
  ) {
    return null;
  }
  return replayProductHpp(
    base,
    rows
      // Batch sebelum HPP manual tidak dihitung lagi, kecuali porsi batalnya.
      .filter((row) => row.voidedAt !== null || costed.includes(row))
      .map((row) => ({
        qtyProduced: row.qtyProduced,
        totalMaterialCost: row.totalMaterialCost,
        existingQty: row.existingQty ?? 0,
        createdAt: row.createdAt.getTime(),
        voidedAt: row.voidedAt?.getTime() ?? null,
      })),
  );
}

/**
 * Batalkan batch produksi (ACTIVE → VOID) selama stoknya belum tersentuh
 * distribusi: kembalikan seluruh bahan ke stok, catat jurnal pembalik, hitung
 * ulang HPP produk, dan simpan alasan pada batch + audit log. Batch hasil adonan dibatalkan bersama
 * semua menu dari adonan yang sama; bila salah satunya sudah dikirim, semuanya
 * ditolak.
 */
export async function voidProductionBatch(
  id: string,
  input: ProductionBatchVoidInput,
  actorId: string,
) {
  const voidReason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({ doughBatchId: productionBatches.doughBatchId })
      .from(productionBatches)
      .where(eq(productionBatches.id, id))
      .limit(1);
    if (!target) {
      throw new ServiceError("Batch produksi tidak ditemukan.", 404);
    }

    const batches = await tx
      .select()
      .from(productionBatches)
      .where(
        target.doughBatchId
          ? or(
              eq(productionBatches.id, id),
              eq(productionBatches.doughBatchId, target.doughBatchId),
            )
          : eq(productionBatches.id, id),
      )
      .orderBy(asc(productionBatches.id))
      .for("update");

    // Kunci semua produknya sebelum bahan, urutannya sama dengan pencatatan.
    // Tanpa `FOR UPDATE` penuh supaya alokasi yang berjalan tidak tertahan.
    await tx
      .select({ id: products.id })
      .from(products)
      .where(
        inArray(
          products.id,
          batches.map((batch) => batch.productId),
        ),
      )
      .orderBy(asc(products.id))
      .for("no key update");

    let result: typeof productionBatches.$inferSelect | undefined;
    for (const batch of batches) {
      const voided = await voidLockedBatch(tx, batch, voidReason, actorId);
      if (batch.id === id) result = voided;
    }
    return result!;
  });
}

async function voidLockedBatch(
  tx: Transaction,
  batch: typeof productionBatches.$inferSelect,
  voidReason: string,
  actorId: string,
) {
  const { id } = batch;
  if (batch.status === "VOID") {
    throw new ServiceError("Batch produksi sudah dibatalkan.", 409, {
      reason: "Batch ini sudah berstatus VOID",
    });
  }
  if (batch.qtyRemaining < batch.qtyProduced) {
    throw new ServiceError(
      batch.doughBatchId
        ? "Sebagian hasil adonan ini sudah dikirim ke cabang, jadi tidak bisa dibatalkan."
        : "Sebagian stok batch sudah didistribusikan ke cabang dan tidak bisa dibatalkan.",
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
            stockQty: rawMaterials.stockQty,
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
    const balanceAfter = material.stockQty + item.qtyUsed;

    await tx
      .update(rawMaterials)
      .set({ stockQty: balanceAfter, updatedAt: new Date() })
      .where(eq(rawMaterials.id, item.rawMaterialId));

    await tx.insert(rawMaterialMovements).values({
      rawMaterialId: item.rawMaterialId,
      type: "PRODUCTION_VOID",
      location: "WAREHOUSE",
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

  const [product] = await tx
    .select({ hpp: products.hpp })
    .from(products)
    .where(eq(products.id, batch.productId));
  const updatedHpp =
    batch.totalMaterialCost > 0
      ? ((await recalculateProductHpp(tx, batch.productId)) ?? product.hpp)
      : product.hpp;
  if (updatedHpp !== product.hpp) {
    await tx
      .update(products)
      .set({ hpp: updatedHpp, updatedAt: voidedAt })
      .where(eq(products.id, batch.productId));
  }

  await recordAudit(
    {
      actorId,
      action: AUDIT_ACTIONS.PRODUCTION_BATCH_VOID,
      entityType: AUDIT_ENTITY_TYPES.PRODUCTION_BATCH,
      entityId: id,
      reason: voidReason,
      before: { ...batchSnapshot(batch, items), hpp: product.hpp },
      after: { ...batchSnapshot(voided, items), hpp: updatedHpp },
    },
    tx,
  );

  return voided;
}
