import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  products,
  restockMaterialItems,
  shiftStock,
  shifts,
  stockAllocationItems,
  stockAllocations,
  transactionItems,
  users,
  type StockAllocationFifoDeduction,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import type {
  stockAllocationCancelSchema,
  stockAllocationCorrectSchema,
  stockAllocationCreateSchema,
  stockAllocationOverrideSchema,
  stockAllocationResolveSchema,
} from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import {
  assertProductsAllowedForBusinessUnit,
  assertStoredProductsAllowedForBusinessUnit,
} from "./business-unit-products";
import { ServiceError } from "./errors";
import {
  deductKitchenStockFifo,
  restoreKitchenBatchQty,
} from "./production-batches";
import {
  lockWarehouseMaterials,
  moveWarehouseMaterial,
} from "./warehouse-stock";

type CreateAllocationInput = z.infer<typeof stockAllocationCreateSchema>;
type OverrideAllocationInput = z.infer<typeof stockAllocationOverrideSchema>;
type CancelAllocationInput = z.infer<typeof stockAllocationCancelSchema>;
type ResolveAllocationInput = z.infer<typeof stockAllocationResolveSchema>;
type CorrectAllocationInput = z.infer<typeof stockAllocationCorrectSchema>;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

const DEFAULT_CREATE_REASON = "Membuat alokasi stok harian";

type AllocationTargetUnit = {
  businessUnitId: string | null;
  businessUnitName: string | null;
};

/**
 * Pastikan cabang/staff tujuan masih ada & aktif, sekaligus kembalikan unit
 * usaha cabang untuk validasi isolasi produk (M03).
 */
export async function assertAllocationTargets(
  tx: Transaction,
  branchId: string | null,
  staffId: string | null,
): Promise<AllocationTargetUnit> {
  if (!branchId && !staffId) {
    throw new ServiceError("Isi minimal cabang atau staff untuk alokasi ini.", 400, {
      branchId: "Pilih cabang atau staff",
    });
  }

  let target: AllocationTargetUnit = {
    businessUnitId: null,
    businessUnitName: null,
  };

  if (branchId) {
    const [branch] = await tx
      .select({
        id: branches.id,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
      })
      .from(branches)
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(and(eq(branches.id, branchId), eq(branches.isActive, true)))
      .limit(1);
    if (!branch) {
      throw new ServiceError("Cabang tidak ditemukan atau sudah nonaktif.", 400, {
        branchId: "Pilih cabang lain",
      });
    }
    target = {
      businessUnitId: branch.businessUnitId,
      businessUnitName: branch.businessUnitName,
    };
  }

  if (staffId) {
    const [staff] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, staffId), eq(users.isActive, true)))
      .limit(1);
    if (!staff) {
      throw new ServiceError("Staff tidak ditemukan atau sudah nonaktif.", 400, {
        staffId: "Pilih staff lain",
      });
    }
  }

  return target;
}

/**
 * Validasi produk unik, ambil snapshot nama/harga/HPP, dan pastikan seluruh
 * produk kompatibel dengan unit usaha cabang tujuan (M03).
 */
export async function loadProductSnapshots(
  tx: Transaction,
  items: { productId: string; allocatedQty: number }[],
  target?: AllocationTargetUnit,
) {
  const uniqueIds = [...new Set(items.map((item) => item.productId))];
  if (uniqueIds.length !== items.length) {
    throw new ServiceError("Ada produk yang dipilih lebih dari sekali.", 400, {
      items: "Gabungkan jumlah produk yang sama",
    });
  }

  const rows = await tx
    .select({
      id: products.id,
      name: products.name,
      sellPrice: products.sellPrice,
      hpp: products.hpp,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(products)
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .where(and(inArray(products.id, uniqueIds), eq(products.isActive, true)));

  if (rows.length !== uniqueIds.length) {
    throw new ServiceError(
      "Beberapa produk tidak tersedia lagi. Muat ulang halaman lalu coba lagi.",
      400,
    );
  }

  if (target) {
    assertProductsAllowedForBusinessUnit(
      rows.map((product) => ({
        productId: product.id,
        productName: product.name,
        businessUnitId: product.businessUnitId,
        businessUnitName: product.businessUnitName,
      })),
      target.businessUnitId,
      target.businessUnitName,
    );
  }

  const byId = new Map(rows.map((product) => [product.id, product]));
  return items.map((item) => {
    const product = byId.get(item.productId)!;
    return {
      productId: product.id,
      productName: product.name,
      unitPrice: product.sellPrice,
      unitHpp: product.hpp,
      allocatedQty: item.allocatedQty,
    };
  });
}

/** Ringkasan item untuk audit log (tanpa perlu query ulang). */
function auditItems(
  items: {
    productId: string;
    productName: string;
    allocatedQty: number;
    reportedQty?: number | null;
    approvedQty?: number | null;
  }[],
) {
  return items.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    allocatedQty: item.allocatedQty,
    reportedQty: item.reportedQty ?? null,
    approvedQty: item.approvedQty ?? null,
  }));
}

/** Pastikan rincian FIFO dari JSONB selalu berupa array {batchId, qty} valid. */
function normalizeFifoDeductions(
  value: StockAllocationFifoDeduction[] | null | undefined,
): StockAllocationFifoDeduction[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({
      batchId: String(item?.batchId ?? ""),
      qty: Math.max(0, Math.round(Number(item?.qty) || 0)),
    }))
    .filter((item) => item.batchId && item.qty > 0);
}

/** Gabungkan pemotongan batch yang sama agar rincian tetap ringkas. */
function mergeFifoDeductions(
  current: StockAllocationFifoDeduction[],
  added: StockAllocationFifoDeduction[],
) {
  const merged = new Map<string, number>();
  for (const item of [...current, ...added]) {
    if (item.qty <= 0) continue;
    merged.set(item.batchId, (merged.get(item.batchId) ?? 0) + item.qty);
  }
  return [...merged].map(([batchId, qty]) => ({ batchId, qty }));
}

type AllocationFifoItem = {
  productId: string;
  productName: string;
  productionBatchId: string | null;
  allocatedQty: number;
  approvedQty?: number | null;
  fifoDeductions: StockAllocationFifoDeduction[];
};

/** Rincian FIFO efektif; alokasi lama memakai batch utama + qty efektif. */
function itemFifoDeductions(item: AllocationFifoItem) {
  const stored = normalizeFifoDeductions(item.fifoDeductions);
  if (stored.length > 0) return stored;
  const qty = item.approvedQty ?? item.allocatedQty;
  if (item.productionBatchId && qty > 0) {
    return [{ batchId: item.productionBatchId, qty }];
  }
  return [];
}

type RestoredFifoEntry = {
  productId: string;
  productName: string;
  batchId: string;
  batchCode: string;
  restoredQty: number;
};

/**
 * Kembalikan qty dari rincian FIFO item alokasi, mulai dari batch terakhir
 * yang dipotong. Alokasi lama tanpa rincian memakai `productionBatchId`
 * sebagai fallback kompatibilitas.
 */
async function restoreAllocationItemFifo(
  tx: Transaction,
  item: AllocationFifoItem,
  qtyToRestore: number,
) {
  const requested = Math.max(0, Math.round(qtyToRestore));
  const deductions = itemFifoDeductions(item);
  if (requested === 0) {
    return {
      restored: [] as RestoredFifoEntry[],
      remaining: deductions,
      primaryBatchId: deductions[0]?.batchId ?? null,
    };
  }
  if (deductions.length === 0) {
    return {
      restored: [] as RestoredFifoEntry[],
      remaining: [] as StockAllocationFifoDeduction[],
      primaryBatchId: null,
    };
  }

  let remainingToRestore = requested;
  const remainingDeductions = [...deductions];
  const restored: RestoredFifoEntry[] = [];

  for (let index = remainingDeductions.length - 1; index >= 0; index -= 1) {
    if (remainingToRestore <= 0) break;
    const deduction = remainingDeductions[index];
    const take = Math.min(deduction.qty, remainingToRestore);
    const result = await restoreKitchenBatchQty(tx, deduction.batchId, take);
    const added = result?.addedQty ?? 0;
    if (result && added > 0) {
      restored.push({
        productId: item.productId,
        productName: item.productName,
        batchId: result.id,
        batchCode: result.batchCode,
        restoredQty: added,
      });
      remainingToRestore -= added;
      remainingDeductions[index] = {
        batchId: deduction.batchId,
        qty: deduction.qty - added,
      };
    }
  }

  const nextDeductions = remainingDeductions.filter((item) => item.qty > 0);
  return {
    restored,
    remaining: nextDeductions,
    primaryBatchId: nextDeductions[0]?.batchId ?? null,
  };
}

/**
 * Buat paket alokasi stok harian (model 2 pintu) beserta snapshot item.
 * `branchId` dan/atau `staffId` wajib terisi; yang kosong dilengkapi staff
 * saat membuka shift. Audit log ditulis dalam transaksi yang sama.
 */
export async function createStockAllocation(
  input: CreateAllocationInput,
  actorId: string,
) {
  return db.transaction((tx) => createStockAllocationTx(tx, input, actorId));
}

/**
 * {@link createStockAllocation} di dalam transaksi pemanggil. `allowDuplicate`
 * dipakai saat staff harus tetap bisa membuka shift walau paket lain untuk
 * cabang yang sama belum dibereskan. `receivedForShiftId` mencatat barang
 * tambahan yang sudah di tangan staff: langsung diterima di shift itu.
 */
export async function createStockAllocationTx(
  tx: Transaction,
  input: CreateAllocationInput,
  actorId: string,
  options: { allowDuplicate?: boolean; receivedForShiftId?: string } = {},
) {
  const allocationDate = input.allocationDate ?? jakartaDateKey();
  const branchId = input.branchId ?? null;
  const staffId = input.staffId ?? null;

  const target = await assertAllocationTargets(tx, branchId, staffId);
  const snapshots = await loadProductSnapshots(tx, input.items, target);

  // Cegah paket ganda PENDING untuk tujuan & tanggal yang sama. Tanpa ini
  // stok dapur bisa terpotong dua kali dan staff bingung memilih paket.
  const duplicateScope = branchId
    ? eq(stockAllocations.branchId, branchId)
    : eq(stockAllocations.staffId, staffId!);
  const [duplicate] = await tx
    .select({ id: stockAllocations.id })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.allocationDate, allocationDate),
        eq(stockAllocations.type, "INITIAL"),
        eq(stockAllocations.status, "PENDING"),
        duplicateScope,
      ),
    )
    .limit(1);
  if (duplicate && !options.allowDuplicate) {
    throw new ServiceError(
      "Sudah ada paket alokasi PENDING untuk tujuan dan tanggal yang sama. Ubah atau batalkan paket lama terlebih dahulu.",
      409,
    );
  }

  // FIFO non-blocking: stok dapur yang tercatat tetap dipotong walau kurang.
  const fifoDeductions: {
    productId: string;
    productName: string;
    requestedQty: number;
    deductions: { batchId: string; qty: number }[];
    primaryBatchId: string | null;
    totalDeducted: number;
    shortfall: number;
  }[] = [];
  const items: ((typeof snapshots)[number] & {
    productionBatchId: string | null;
    fifoDeductions: StockAllocationFifoDeduction[];
  })[] = [];
  const fifoPlans = await deductKitchenStockFifo(
    tx,
    snapshots.map((item) => ({
      productId: item.productId,
      qty: item.allocatedQty,
    })),
  );
  for (const [index, item] of snapshots.entries()) {
    const fifo = fifoPlans[index];
    fifoDeductions.push({
      productId: item.productId,
      productName: item.productName,
      requestedQty: item.allocatedQty,
      deductions: fifo.deductions,
      primaryBatchId: fifo.primaryBatchId,
      totalDeducted: fifo.totalDeducted,
      shortfall: fifo.shortfall,
    });
    items.push({
      ...item,
      productionBatchId: fifo.primaryBatchId,
      fifoDeductions: fifo.deductions,
    });
  }

  const [allocation] = await tx
    .insert(stockAllocations)
    .values({
      allocationDate,
      branchId,
      staffId,
      note: input.note ?? null,
      createdById: actorId,
      ...(options.receivedForShiftId
        ? {
            type: "RESTOCK" as const,
            status: "RECEIVED" as const,
            shiftId: options.receivedForShiftId,
            receivedById: actorId,
            receivedAt: new Date(),
          }
        : { type: "INITIAL" as const, status: "PENDING" as const }),
    })
    .returning({
      id: stockAllocations.id,
      allocationDate: stockAllocations.allocationDate,
      type: stockAllocations.type,
      status: stockAllocations.status,
      branchId: stockAllocations.branchId,
      staffId: stockAllocations.staffId,
      createdAt: stockAllocations.createdAt,
    });

  await tx.insert(stockAllocationItems).values(
    items.map((item) => ({
      allocationId: allocation.id,
      ...item,
    })),
  );

  await recordAudit(
    {
      actorId,
      action: AUDIT_ACTIONS.ALLOCATION_CREATE,
      entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
      entityId: allocation.id,
      reason: input.note?.trim() || DEFAULT_CREATE_REASON,
      before: {},
      after: {
        allocationDate: allocation.allocationDate,
        type: allocation.type,
        status: allocation.status,
        branchId,
        staffId,
        itemCount: items.length,
        items: auditItems(items),
        fifoDeductions,
      },
    },
    tx,
  );

  return {
    ...allocation,
    createdAt: allocation.createdAt.toISOString(),
    itemCount: items.length,
    items,
  };
}

/**
 * Override alokasi selama masih PENDING (H03). Staff/cabang boleh dikosongkan
 * kembali, dan daftar item (bila dikirim) menggantikan seluruh item lama.
 * Nilai sebelum/sesudah dicatat lengkap di audit log.
 */
export async function overrideStockAllocation(
  id: string,
  input: OverrideAllocationInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(stockAllocations)
      .where(eq(stockAllocations.id, id))
      .for("update")
      .limit(1);

    if (!current) {
      throw new ServiceError("Alokasi stok tidak ditemukan.", 404);
    }
    if (current.status !== "PENDING") {
      throw new ServiceError(
        "Hanya alokasi yang masih menunggu (PENDING) yang bisa diubah.",
        409,
      );
    }

    const branchId =
      input.branchId !== undefined ? input.branchId : current.branchId;
    const staffId =
      input.staffId !== undefined ? input.staffId : current.staffId;
    const target = await assertAllocationTargets(tx, branchId, staffId);

    const beforeItems = await tx
      .select({
        productId: stockAllocationItems.productId,
        productName: stockAllocationItems.productName,
        productionBatchId: stockAllocationItems.productionBatchId,
        fifoDeductions: stockAllocationItems.fifoDeductions,
        allocatedQty: stockAllocationItems.allocatedQty,
        reportedQty: stockAllocationItems.reportedQty,
        approvedQty: stockAllocationItems.approvedQty,
      })
      .from(stockAllocationItems)
      .where(eq(stockAllocationItems.allocationId, id))
      .for("update");

    let nextItems = beforeItems;
    const restoredForOverride: RestoredFifoEntry[] = [];
    const deductedForOverride: {
      productId: string;
      productName: string;
      requestedQty: number;
      deductions: StockAllocationFifoDeduction[];
      primaryBatchId: string | null;
      totalDeducted: number;
      shortfall: number;
    }[] = [];
    if (input.items) {
      const snapshots = await loadProductSnapshots(tx, input.items, target);
      for (const item of beforeItems) {
        const restored = await restoreAllocationItemFifo(
          tx,
          item,
          item.approvedQty ?? item.allocatedQty,
        );
        restoredForOverride.push(...restored.restored);
      }
      const fifoPlans = await deductKitchenStockFifo(
        tx,
        snapshots.map((item) => ({
          productId: item.productId,
          qty: item.allocatedQty,
        })),
      );
      const nextRows = snapshots.map((item, index) => {
        const fifo = fifoPlans[index];
        deductedForOverride.push({
          productId: item.productId,
          productName: item.productName,
          requestedQty: item.allocatedQty,
          deductions: fifo.deductions,
          primaryBatchId: fifo.primaryBatchId,
          totalDeducted: fifo.totalDeducted,
          shortfall: fifo.shortfall,
        });
        return {
          allocationId: id,
          ...item,
          productionBatchId: fifo.primaryBatchId,
          fifoDeductions: fifo.deductions,
        };
      });
      await tx
        .delete(stockAllocationItems)
        .where(eq(stockAllocationItems.allocationId, id));
      await tx.insert(stockAllocationItems).values(nextRows);
      nextItems = snapshots.map((item) => ({
        ...item,
        productionBatchId: null,
        fifoDeductions: [] as StockAllocationFifoDeduction[],
        reportedQty: null,
        approvedQty: null,
      }));
    } else {
      await assertStoredProductsAllowedForBusinessUnit(
        tx,
        beforeItems,
        target.businessUnitId,
        target.businessUnitName,
      );
    }

    const nextNote = input.note !== undefined ? input.note : current.note;
    await tx
      .update(stockAllocations)
      .set({
        branchId,
        staffId,
        note: nextNote,
        updatedAt: new Date(),
      })
      .where(eq(stockAllocations.id, id));

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.ALLOCATION_OVERRIDE,
        entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
        entityId: id,
        reason: nextNote?.trim() || "Override alokasi stok harian",
        before: {
          branchId: current.branchId,
          staffId: current.staffId,
          note: current.note,
          items: auditItems(beforeItems),
        },
        after: {
          branchId,
          staffId,
          note: nextNote,
          items: auditItems(nextItems),
          kitchenRestored: restoredForOverride,
          kitchenDeducted: deductedForOverride,
        },
      },
      tx,
    );

    return {
      id,
      branchId,
      staffId,
      note: nextNote,
      itemCount: nextItems.length,
      items: nextItems,
    };
  });
}

/**
 * Batalkan alokasi yang masih PENDING (H03). Alasan disimpan di `resolveNote`
 * dan audit log agar alokasi yang batal tetap bisa ditelusuri.
 */
export async function cancelStockAllocation(
  id: string,
  actorId: string,
  input: CancelAllocationInput,
) {
  return db.transaction((tx) => cancelStockAllocationTx(tx, id, actorId, input));
}

/** {@link cancelStockAllocation} di dalam transaksi pemanggil. */
export async function cancelStockAllocationTx(
  tx: Transaction,
  id: string,
  actorId: string | null,
  input: CancelAllocationInput,
) {
  const reason = requireReversalReason(input.reason);

  const [allocation] = await tx
    .select()
    .from(stockAllocations)
    .where(eq(stockAllocations.id, id))
    .for("update")
    .limit(1);

  if (!allocation) {
    throw new ServiceError("Alokasi stok tidak ditemukan.", 404);
  }
  if (allocation.status !== "PENDING") {
    throw new ServiceError(
      "Hanya alokasi yang masih menunggu (PENDING) yang bisa dibatalkan.",
      409,
    );
  }

  const items = await tx
    .select({
      productId: stockAllocationItems.productId,
      productionBatchId: stockAllocationItems.productionBatchId,
      fifoDeductions: stockAllocationItems.fifoDeductions,
      productName: stockAllocationItems.productName,
      allocatedQty: stockAllocationItems.allocatedQty,
      approvedQty: stockAllocationItems.approvedQty,
    })
    .from(stockAllocationItems)
    .where(eq(stockAllocationItems.allocationId, id))
    .for("update");

  const restoredBatches: RestoredFifoEntry[] = [];
  for (const item of items) {
    const restored = await restoreAllocationItemFifo(
      tx,
      item,
      item.approvedQty ?? item.allocatedQty,
    );
    restoredBatches.push(...restored.restored);
  }

  // Barang pendukung pada restock juga dikembalikan ke stok gudang.
  const materialItems = await tx
    .select()
    .from(restockMaterialItems)
    .where(eq(restockMaterialItems.allocationId, id))
    .for("update");
  const lockedMaterials = await lockWarehouseMaterials(
    tx,
    materialItems.map((item) => item.rawMaterialId),
  );
  const restoredMaterials: {
    rawMaterialId: string;
    materialName: string;
    restoredQty: number;
  }[] = [];
  for (const item of materialItems) {
    const material = lockedMaterials.get(item.rawMaterialId);
    if (!material) continue;
    const qtyToRestore = item.sentQty - (item.finalQty ?? 0);
    if (qtyToRestore <= 0) continue;
    await moveWarehouseMaterial(tx, {
      material,
      qtyDelta: qtyToRestore,
      unitCostCents: item.unitCostCents,
      referenceType: "RESTOCK",
      referenceId: id,
      note: reason,
      actorId,
    });
    restoredMaterials.push({
      rawMaterialId: item.rawMaterialId,
      materialName: item.materialName,
      restoredQty: qtyToRestore,
    });
  }

  const cancelledAt = new Date();
  await tx
    .update(stockAllocations)
    .set({
      status: "CANCELLED",
      resolveNote: reason,
      resolvedAt: cancelledAt,
      resolvedById: actorId,
      updatedAt: cancelledAt,
    })
    .where(eq(stockAllocations.id, id));

  await recordAudit(
    {
      actorId,
      action: AUDIT_ACTIONS.ALLOCATION_CANCEL,
      entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
      entityId: id,
      reason,
      before: {
        status: allocation.status,
        branchId: allocation.branchId,
        staffId: allocation.staffId,
        shiftId: allocation.shiftId,
        note: allocation.note,
      },
      after: {
        status: "CANCELLED",
        resolveNote: reason,
        resolvedAt: cancelledAt.toISOString(),
        resolvedById: actorId,
        fifoRestored: restoredBatches,
        materialsRestored: restoredMaterials,
      },
    },
    tx,
  );

  return {
    id,
    status: "CANCELLED" as const,
    resolvedAt: cancelledAt.toISOString(),
    reason,
    restoredItems: restoredBatches.length,
  };
}

/**
 * Selesaikan laporan selisih terima (H03).
 *
 * - `APPROVE_STAFF`: stok aktif mengikuti angka fisik staff. Baris `shifts`
 *   dan `shift_stock` dikunci `FOR UPDATE`, lalu `sold_qty` divalidasi agar
 *   tidak melebihi total baru. Bila sudah terlanjur terjual lebih banyak,
 *   permintaan ditolak 409.
 * - `KEEP_ADMIN`: stok tetap memakai angka admin (`allocatedQty`).
 *
 * `approvedQty` selalu diisi pada seluruh item agar jejak keputusan lengkap.
 */
export async function resolveAllocationDiscrepancy(
  allocationId: string,
  input: ResolveAllocationInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [allocation] = await tx
      .select()
      .from(stockAllocations)
      .where(eq(stockAllocations.id, allocationId))
      .for("update")
      .limit(1);

    if (!allocation) {
      throw new ServiceError("Alokasi stok tidak ditemukan.", 404);
    }
    if (allocation.status !== "DISCREPANCY") {
      throw new ServiceError(
        "Alokasi ini tidak sedang menunggu resolusi selisih terima.",
        409,
      );
    }
    if (!allocation.shiftId) {
      throw new ServiceError(
        "Alokasi belum dipakai membuka shift, jadi belum ada selisih untuk diselesaikan.",
        409,
      );
    }

    const items = await tx
      .select()
      .from(stockAllocationItems)
      .where(eq(stockAllocationItems.allocationId, allocationId))
      .for("update");
    const materialItems = await tx
      .select()
      .from(restockMaterialItems)
      .where(eq(restockMaterialItems.allocationId, allocationId))
      .for("update");
    if (items.length === 0 && materialItems.length === 0) {
      throw new ServiceError("Alokasi ini tidak memiliki item stok.", 409);
    }

    const [shift] = await tx
      .select({ id: shifts.id, status: shifts.status })
      .from(shifts)
      .where(eq(shifts.id, allocation.shiftId))
      .for("update")
      .limit(1);
    if (!shift) {
      throw new ServiceError("Shift terkait alokasi ini tidak ditemukan.", 409);
    }

    const stockRows = await tx
      .select({
        id: shiftStock.id,
        productId: shiftStock.productId,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, allocation.shiftId))
      .for("update");

    const stockByProduct = new Map<string, (typeof stockRows)[number]>();
    for (const row of stockRows) {
      if (row.productId) stockByProduct.set(row.productId, row);
    }

    const changes = items.map((item) => {
      const stock = stockByProduct.get(item.productId);
      if (!stock) {
        throw new ServiceError(
          `Stok ${item.productName} tidak ditemukan pada shift ini.`,
          409,
        );
      }

      const newQty =
        input.decision === "APPROVE_STAFF"
          ? (item.reportedQty ?? item.allocatedQty)
          : item.allocatedQty;

      // INITIAL menggantikan opening_stock; RESTOCK menyesuaikan tambahannya
      // saja agar tidak menimpa opening_stock atau restock lain (H05).
      const newOpeningStock =
        allocation.type === "INITIAL" ? newQty : stock.openingStock;
      const newRestockedQty =
        allocation.type === "INITIAL"
          ? stock.restockedQty
          : stock.restockedQty - item.allocatedQty + newQty;

      if (newRestockedQty < 0) {
        throw new ServiceError(
          `Jumlah restock ${item.productName} tidak konsisten dengan stok shift.`,
          409,
        );
      }
      // CHECK `shift_stock_total_opening_positive` mewajibkan total awal +
      // restock > 0, tetapi membolehkan baris restock murni (opening 0).
      const newTotal = newOpeningStock + newRestockedQty;
      if (newOpeningStock < 0 || newTotal <= 0) {
        throw new ServiceError(
          `Stok ${item.productName} tidak boleh menjadi 0. Batalkan alokasi atau gunakan angka lain.`,
          400,
        );
      }

      if (stock.soldQty > newTotal) {
        throw new ServiceError(
          `Stok ${item.productName} tidak bisa disesuaikan: sudah terjual ${stock.soldQty} pcs, sedangkan angka baru hanya ${newTotal} pcs.`,
          409,
        );
      }

      return { item, stock, newQty, newOpeningStock, newRestockedQty };
    });

    const kitchenRestored: RestoredFifoEntry[] = [];
    const kitchenDeducted: {
      productId: string;
      productName: string;
      requestedQty: number;
      deductions: StockAllocationFifoDeduction[];
      primaryBatchId: string | null;
      totalDeducted: number;
      shortfall: number;
    }[] = [];
    const fifoByProduct = new Map<
      string,
      {
        primaryBatchId: string | null;
        fifoDeductions: StockAllocationFifoDeduction[];
      }
    >();

    for (const change of changes) {
      const oldQty = change.item.approvedQty ?? change.item.allocatedQty;
      const delta = change.newQty - oldQty;
      let deductions = itemFifoDeductions(change.item);
      let primary = change.item.productionBatchId;

      if (delta < 0) {
        const restored = await restoreAllocationItemFifo(
          tx,
          change.item,
          Math.abs(delta),
        );
        kitchenRestored.push(...restored.restored);
        deductions = restored.remaining;
        primary = restored.primaryBatchId;
      } else if (delta > 0) {
        const [fifo] = await deductKitchenStockFifo(tx, [
          { productId: change.item.productId, qty: delta },
        ]);
        if (fifo) {
          kitchenDeducted.push({
            productId: change.item.productId,
            productName: change.item.productName,
            requestedQty: delta,
            deductions: fifo.deductions,
            primaryBatchId: fifo.primaryBatchId,
            totalDeducted: fifo.totalDeducted,
            shortfall: fifo.shortfall,
          });
          deductions = mergeFifoDeductions(deductions, fifo.deductions);
          primary = deductions[0]?.batchId ?? fifo.primaryBatchId ?? primary;
        }
      }
      fifoByProduct.set(change.item.productId, {
        primaryBatchId: primary,
        fifoDeductions: deductions,
      });
    }

    for (const change of changes) {
      const fifo = fifoByProduct.get(change.item.productId);
      await tx
        .update(shiftStock)
        .set({
          openingStock: change.newOpeningStock,
          restockedQty: change.newRestockedQty,
        })
        .where(eq(shiftStock.id, change.stock.id));

      await tx
        .update(stockAllocationItems)
        .set({
          approvedQty: change.newQty,
          productionBatchId: fifo?.primaryBatchId ?? null,
          fifoDeductions: fifo?.fifoDeductions ?? [],
        })
        .where(eq(stockAllocationItems.id, change.item.id));
    }

    const resolveNote =
      input.note ??
      (input.decision === "APPROVE_STAFF"
        ? "Menyetujui angka fisik staf"
        : "Mempertahankan angka admin");

    const materialChanges = materialItems.map((item) => {
      const newQty =
        input.decision === "APPROVE_STAFF"
          ? (item.reportedQty ?? item.sentQty)
          : item.sentQty;
      return { item, newQty, warehouseDelta: item.sentQty - newQty };
    });
    const lockedMaterials = await lockWarehouseMaterials(
      tx,
      materialChanges
        .filter((change) => change.warehouseDelta !== 0)
        .map((change) => change.item.rawMaterialId),
    );
    const warehouseAdjusted: {
      rawMaterialId: string;
      materialName: string;
      sentQty: number;
      reportedQty: number | null;
      finalQty: number;
      qtyDelta: number;
    }[] = [];
    for (const change of materialChanges) {
      await tx
        .update(restockMaterialItems)
        .set({ finalQty: change.newQty })
        .where(eq(restockMaterialItems.id, change.item.id));
      if (change.warehouseDelta !== 0) {
        const material = lockedMaterials.get(change.item.rawMaterialId);
        if (material) {
          await moveWarehouseMaterial(tx, {
            material,
            qtyDelta: change.warehouseDelta,
            unitCostCents: change.item.unitCostCents,
            referenceType: "RESTOCK",
            referenceId: allocationId,
            note: resolveNote,
            actorId,
          });
          warehouseAdjusted.push({
            rawMaterialId: change.item.rawMaterialId,
            materialName: change.item.materialName,
            sentQty: change.item.sentQty,
            reportedQty: change.item.reportedQty,
            finalQty: change.newQty,
            qtyDelta: change.warehouseDelta,
          });
        }
      }
    }

    const resolvedAt = new Date();
    await tx
      .update(stockAllocations)
      .set({
        status: "RESOLVED",
        resolvedAt,
        resolvedById: actorId,
        resolveNote,
        updatedAt: resolvedAt,
      })
      .where(eq(stockAllocations.id, allocationId));

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.ALLOCATION_RESOLVE,
        entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
        entityId: allocationId,
        reason: resolveNote,
        before: {
          status: allocation.status,
          shiftId: allocation.shiftId,
          items: changes.map((change) => ({
            productId: change.item.productId,
            productName: change.item.productName,
            allocatedQty: change.item.allocatedQty,
            reportedQty: change.item.reportedQty,
            soldQty: change.stock.soldQty,
            openingStock: change.stock.openingStock,
            restockedQty: change.stock.restockedQty,
          })),
          materials: materialChanges.map((change) => ({
            rawMaterialId: change.item.rawMaterialId,
            materialName: change.item.materialName,
            sentQty: change.item.sentQty,
            reportedQty: change.item.reportedQty,
          })),
        },
        after: {
          status: "RESOLVED",
          decision: input.decision,
          resolveNote,
          resolvedAt: resolvedAt.toISOString(),
          resolvedById: actorId,
          items: changes.map((change) => ({
            productId: change.item.productId,
            productName: change.item.productName,
            approvedQty: change.newQty,
            openingStock: change.newOpeningStock,
            restockedQty: change.newRestockedQty,
            totalQty: change.newOpeningStock + change.newRestockedQty,
          })),
          materials: materialChanges.map((change) => ({
            rawMaterialId: change.item.rawMaterialId,
            materialName: change.item.materialName,
            finalQty: change.newQty,
          })),
          kitchenRestored,
          kitchenDeducted,
          warehouseAdjusted,
        },
      },
      tx,
    );

    return {
      id: allocationId,
      status: "RESOLVED" as const,
      decision: input.decision,
      shiftId: allocation.shiftId,
      resolvedAt: resolvedAt.toISOString(),
      items: changes.map((change) => ({
        productId: change.item.productId,
        productName: change.item.productName,
        approvedQty: change.newQty,
        totalQty: change.newOpeningStock + change.newRestockedQty,
      })),
      materials: materialChanges.map((change) => ({
        rawMaterialId: change.item.rawMaterialId,
        materialName: change.item.materialName,
        finalQty: change.newQty,
      })),
    };
  });
}

/**
 * Koreksi alokasi stok yang sudah diterima (`RECEIVED` atau `RESOLVED`).
 * Menyesuaikan `stock_allocation_items.approvedQty`, `shift_stock` pada shift
 * terkait, serta stok dapur (`production_batches`) bila alokasi terhubung batch.
 */
export async function correctStockAllocation(
  allocationId: string,
  input: CorrectAllocationInput,
  actorId: string,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [allocation] = await tx
      .select()
      .from(stockAllocations)
      .where(eq(stockAllocations.id, allocationId))
      .for("update")
      .limit(1);

    if (!allocation) {
      throw new ServiceError("Alokasi stok tidak ditemukan.", 404);
    }
    if (allocation.status !== "RECEIVED" && allocation.status !== "RESOLVED") {
      throw new ServiceError(
        "Hanya alokasi yang sudah diterima (RECEIVED/RESOLVED) yang bisa dikoreksi.",
        409,
      );
    }
    if (!allocation.shiftId) {
      throw new ServiceError(
        "Alokasi belum terhubung ke shift sehingga tidak bisa dikoreksi.",
        409,
      );
    }

    const [shift] = await tx
      .select({
        id: shifts.id,
        branchId: shifts.branchId,
        status: shifts.status,
      })
      .from(shifts)
      .where(eq(shifts.id, allocation.shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift terkait alokasi ini tidak ditemukan.", 409);
    }
    if (shift.status === "CANCELLED") {
      throw new ServiceError(
        "Alokasi pada shift yang sudah dibatalkan tidak bisa dikoreksi.",
        409,
      );
    }

    const seenProductIds = new Set<string>();
    for (const item of input.items) {
      if (seenProductIds.has(item.productId)) {
        throw new ServiceError("Ada produk yang dipilih lebih dari sekali.", 400, {
          items: "Gabungkan jumlah produk yang sama",
        });
      }
      seenProductIds.add(item.productId);
    }

    const existingItems = await tx
      .select()
      .from(stockAllocationItems)
      .where(eq(stockAllocationItems.allocationId, allocationId))
      .for("update");

    const stockRows = await tx
      .select({
        id: shiftStock.id,
        productId: shiftStock.productId,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
        wasteQty: shiftStock.wasteQty,
        physicalStock: shiftStock.physicalStock,
        sortOrder: shiftStock.sortOrder,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, allocation.shiftId))
      .for("update");

    const [branch] = await tx
      .select({
        id: branches.id,
        businessUnitId: branches.businessUnitId,
        businessUnitName: businessUnits.name,
      })
      .from(branches)
      .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
      .where(eq(branches.id, shift.branchId))
      .limit(1);

    const target: AllocationTargetUnit = branch
      ? {
          businessUnitId: branch.businessUnitId,
          businessUnitName: branch.businessUnitName,
        }
      : { businessUnitId: null, businessUnitName: null };

    const existingByProduct = new Map(
      existingItems.map((item) => [item.productId, item]),
    );
    const desiredQtyByProduct = new Map(
      input.items.map((item) => [item.productId, item.qty]),
    );

    const newProductIds = input.items
      .filter((item) => !existingByProduct.has(item.productId) && item.qty > 0)
      .map((item) => item.productId);

    type NewProductSnapshot = {
      productId: string;
      productName: string;
      category: string;
      unitPrice: number;
      unitHpp: number;
    };
    const newProductById = new Map<string, NewProductSnapshot>();

    if (newProductIds.length > 0) {
      const productRows = await tx
        .select({
          id: products.id,
          name: products.name,
          category: products.category,
          sellPrice: products.sellPrice,
          hpp: products.hpp,
          businessUnitId: products.businessUnitId,
          businessUnitName: businessUnits.name,
        })
        .from(products)
        .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
        .where(
          and(inArray(products.id, newProductIds), eq(products.isActive, true)),
        );

      if (productRows.length !== newProductIds.length) {
        throw new ServiceError(
          "Beberapa produk tidak tersedia lagi. Muat ulang halaman lalu coba lagi.",
          400,
        );
      }

      assertProductsAllowedForBusinessUnit(
        productRows.map((product) => ({
          productId: product.id,
          productName: product.name,
          businessUnitId: product.businessUnitId,
          businessUnitName: product.businessUnitName,
        })),
        target.businessUnitId,
        target.businessUnitName,
      );

      for (const product of productRows) {
        newProductById.set(product.id, {
          productId: product.id,
          productName: product.name,
          category: product.category,
          unitPrice: product.sellPrice,
          unitHpp: product.hpp,
        });
      }
    }

    const stockByProduct = new Map<string, (typeof stockRows)[number]>();
    for (const row of stockRows) {
      if (row.productId) stockByProduct.set(row.productId, row);
    }

    type ChangedItemPlan = {
      kind: "existing" | "new";
      productId: string;
      productName: string;
      category?: string;
      unitPrice: number;
      unitHpp: number;
      existingItem?: (typeof existingItems)[number];
      stock?: (typeof stockRows)[number];
      oldEffectiveQty: number;
      newQty: number;
      delta: number;
      newOpeningStock: number;
      newRestockedQty: number;
      deleteStockId: string | null;
      nextDeductions?: StockAllocationFifoDeduction[];
      nextPrimaryBatchId?: string | null;
    };

    const changedPlans: ChangedItemPlan[] = [];

    for (const existingItem of existingItems) {
      const newQty = desiredQtyByProduct.get(existingItem.productId) ?? 0;
      const oldEffectiveQty =
        existingItem.approvedQty ?? existingItem.allocatedQty;
      const delta = newQty - oldEffectiveQty;
      if (delta === 0) continue;

      const stock = stockByProduct.get(existingItem.productId);
      const newOpeningStock =
        allocation.type === "INITIAL"
          ? (stock?.openingStock ?? 0) + delta
          : (stock?.openingStock ?? 0);
      const newRestockedQty =
        allocation.type === "RESTOCK"
          ? (stock?.restockedQty ?? 0) + delta
          : (stock?.restockedQty ?? 0);

      changedPlans.push({
        kind: "existing",
        productId: existingItem.productId,
        productName: existingItem.productName,
        unitPrice: existingItem.unitPrice,
        unitHpp: existingItem.unitHpp,
        existingItem,
        stock,
        oldEffectiveQty,
        newQty,
        delta,
        newOpeningStock,
        newRestockedQty,
        deleteStockId: null,
      });
    }

    for (const productId of newProductIds) {
      const newQty = desiredQtyByProduct.get(productId) ?? 0;
      if (newQty <= 0) continue;
      const snapshot = newProductById.get(productId)!;
      const stock = stockByProduct.get(productId);
      const delta = newQty;
      const newOpeningStock =
        allocation.type === "INITIAL"
          ? (stock?.openingStock ?? 0) + delta
          : (stock?.openingStock ?? 0);
      const newRestockedQty =
        allocation.type === "RESTOCK"
          ? (stock?.restockedQty ?? 0) + delta
          : (stock?.restockedQty ?? 0);

      changedPlans.push({
        kind: "new",
        productId: snapshot.productId,
        productName: snapshot.productName,
        category: snapshot.category,
        unitPrice: snapshot.unitPrice,
        unitHpp: snapshot.unitHpp,
        stock,
        oldEffectiveQty: 0,
        newQty,
        delta,
        newOpeningStock,
        newRestockedQty,
        deleteStockId: null,
      });
    }

    if (changedPlans.length === 0) {
      throw new ServiceError(
        "Tidak ada perubahan jumlah stok untuk dikoreksi.",
        400,
      );
    }

    const stockDeleteIds: string[] = [];
    const missingStockExistingProductIds: string[] = [];

    for (const plan of changedPlans) {
      if (plan.newOpeningStock < 0 || plan.newRestockedQty < 0) {
        throw new ServiceError(
          `Jumlah stok ${plan.productName} tidak konsisten dengan stok shift.`,
          409,
        );
      }

      const newTotal = plan.newOpeningStock + plan.newRestockedQty;
      if (plan.stock && plan.stock.soldQty > newTotal) {
        throw new ServiceError(
          `Stok ${plan.productName} tidak bisa dikoreksi: sudah terjual ${plan.stock.soldQty} pcs, sedangkan total baru hanya ${newTotal} pcs.`,
          409,
        );
      }

      if (plan.stock && newTotal === 0) {
        if (
          plan.stock.wasteQty > 0 ||
          (plan.stock.physicalStock !== null && plan.stock.physicalStock > 0)
        ) {
          throw new ServiceError(
            `Stok ${plan.productName} tidak bisa dijadikan 0 karena sudah ada catatan waste atau hitung fisik.`,
            409,
          );
        }

        const [txItem] = await tx
          .select({ id: transactionItems.id })
          .from(transactionItems)
          .where(eq(transactionItems.shiftStockId, plan.stock.id))
          .limit(1);
        if (txItem) {
          throw new ServiceError(
            `Stok ${plan.productName} tidak bisa dijadikan 0 karena sudah memiliki riwayat transaksi di shift ini.`,
            409,
          );
        }

        plan.deleteStockId = plan.stock.id;
        stockDeleteIds.push(plan.stock.id);
      } else if (!plan.stock && newTotal > 0 && plan.kind === "existing") {
        missingStockExistingProductIds.push(plan.productId);
      }
    }

    const stockInsertionCount = changedPlans.filter(
      (plan) => !plan.stock && plan.newOpeningStock + plan.newRestockedQty > 0,
    ).length;

    if (stockRows.length - stockDeleteIds.length + stockInsertionCount < 1) {
      throw new ServiceError(
        "Shift harus memiliki minimal satu produk dengan stok lebih dari 0.",
        400,
      );
    }

    const existingCategoryByProduct = new Map<string, string>();
    if (missingStockExistingProductIds.length > 0) {
      const catRows = await tx
        .select({ id: products.id, category: products.category })
        .from(products)
        .where(inArray(products.id, missingStockExistingProductIds));
      for (const row of catRows) {
        existingCategoryByProduct.set(row.id, row.category);
      }
    }

    const kitchenRestored: {
      productId: string;
      productName: string;
      batchId: string;
      batchCode: string;
      restoredQty: number;
    }[] = [];
    const kitchenDeducted: {
      productId: string;
      productName: string;
      requestedQty: number;
      deductions: { batchId: string; qty: number }[];
      primaryBatchId: string | null;
      totalDeducted: number;
      shortfall: number;
    }[] = [];

    const deductPlans: { plan: ChangedItemPlan; qty: number }[] = [];

    for (const plan of changedPlans) {
      if (plan.kind === "existing" && plan.existingItem) {
        const existingDeductions = itemFifoDeductions(plan.existingItem);
        if (plan.delta < 0) {
          const restored = await restoreAllocationItemFifo(
            tx,
            plan.existingItem,
            Math.abs(plan.delta),
          );
          kitchenRestored.push(...restored.restored);
          plan.nextDeductions = restored.remaining;
          plan.nextPrimaryBatchId = restored.primaryBatchId;
        } else if (plan.delta > 0) {
          plan.nextDeductions = existingDeductions;
          deductPlans.push({ plan, qty: plan.delta });
        }
      } else if (plan.kind === "new" && plan.newQty > 0) {
        deductPlans.push({ plan, qty: plan.newQty });
      }
    }

    const fifoPlans = await deductKitchenStockFifo(
      tx,
      deductPlans.map(({ plan, qty }) => ({ productId: plan.productId, qty })),
    );
    for (const [index, { plan, qty }] of deductPlans.entries()) {
      const fifo = fifoPlans[index];
      kitchenDeducted.push({
        productId: plan.productId,
        productName: plan.productName,
        requestedQty: qty,
        deductions: fifo.deductions,
        primaryBatchId: fifo.primaryBatchId,
        totalDeducted: fifo.totalDeducted,
        shortfall: fifo.shortfall,
      });
      if (plan.kind === "new") {
        plan.nextDeductions = fifo.deductions;
        plan.nextPrimaryBatchId = fifo.primaryBatchId;
      } else if (plan.kind === "existing") {
        const merged = mergeFifoDeductions(
          plan.nextDeductions ?? [],
          fifo.deductions,
        );
        plan.nextDeductions = merged;
        plan.nextPrimaryBatchId =
          merged[0]?.batchId ??
          fifo.primaryBatchId ??
          plan.existingItem?.productionBatchId ??
          null;
      }
    }

    if (stockDeleteIds.length > 0) {
      await tx
        .delete(shiftStock)
        .where(inArray(shiftStock.id, stockDeleteIds));
    }

    let nextSortOrder =
      stockRows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

    for (const plan of changedPlans) {
      const newTotal = plan.newOpeningStock + plan.newRestockedQty;
      if (plan.stock) {
        if (!plan.deleteStockId) {
          await tx
            .update(shiftStock)
            .set({
              openingStock: plan.newOpeningStock,
              restockedQty: plan.newRestockedQty,
            })
            .where(eq(shiftStock.id, plan.stock.id));
        }
      } else if (newTotal > 0) {
        await tx.insert(shiftStock).values({
          shiftId: allocation.shiftId,
          productId: plan.productId,
          productName: plan.productName,
          category:
            plan.category ??
            existingCategoryByProduct.get(plan.productId) ??
            "Snack",
          unitPrice: plan.unitPrice,
          unitHpp: plan.unitHpp,
          openingStock: plan.newOpeningStock,
          restockedQty: plan.newRestockedQty,
          sortOrder: nextSortOrder++,
        });
      }

      if (plan.kind === "existing" && plan.existingItem) {
        await tx
          .update(stockAllocationItems)
          .set({
            approvedQty: plan.newQty,
            productionBatchId:
              plan.nextPrimaryBatchId !== undefined
                ? plan.nextPrimaryBatchId
                : plan.existingItem.productionBatchId,
            fifoDeductions:
              plan.nextDeductions ?? itemFifoDeductions(plan.existingItem),
          })
          .where(eq(stockAllocationItems.id, plan.existingItem.id));
      } else if (plan.kind === "new" && plan.newQty > 0) {
        await tx.insert(stockAllocationItems).values({
          allocationId,
          productId: plan.productId,
          productionBatchId: plan.nextPrimaryBatchId ?? null,
          fifoDeductions: plan.nextDeductions ?? [],
          productName: plan.productName,
          unitPrice: plan.unitPrice,
          unitHpp: plan.unitHpp,
          allocatedQty: plan.newQty,
          approvedQty: plan.newQty,
        });
      }
    }

    const now = new Date();
    await tx
      .update(stockAllocations)
      .set({
        resolveNote: reason,
        resolvedAt: now,
        resolvedById: actorId,
        updatedAt: now,
      })
      .where(eq(stockAllocations.id, allocationId));

    const beforeItems = existingItems.map((item) => {
      const stock = stockByProduct.get(item.productId);
      return {
        productId: item.productId,
        productName: item.productName,
        allocatedQty: item.allocatedQty,
        reportedQty: item.reportedQty,
        approvedQty: item.approvedQty,
        effectiveQty: item.approvedQty ?? item.allocatedQty,
        openingStock: stock?.openingStock ?? null,
        restockedQty: stock?.restockedQty ?? null,
        soldQty: stock?.soldQty ?? 0,
      };
    });

    const changedByProduct = new Map(
      changedPlans.map((plan) => [plan.productId, plan]),
    );
    const afterItems = [
      ...existingItems.map((item) => {
        const plan = changedByProduct.get(item.productId);
        const approvedQty = plan ? plan.newQty : item.approvedQty;
        const effectiveQty = plan
          ? plan.newQty
          : (item.approvedQty ?? item.allocatedQty);
        const stock = stockByProduct.get(item.productId);
        return {
          productId: item.productId,
          productName: item.productName,
          allocatedQty: item.allocatedQty,
          approvedQty,
          effectiveQty,
          openingStock: plan
            ? plan.newOpeningStock
            : (stock?.openingStock ?? null),
          restockedQty: plan
            ? plan.newRestockedQty
            : (stock?.restockedQty ?? null),
        };
      }),
      ...changedPlans
        .filter((plan) => plan.kind === "new")
        .map((plan) => ({
          productId: plan.productId,
          productName: plan.productName,
          allocatedQty: plan.newQty,
          approvedQty: plan.newQty,
          effectiveQty: plan.newQty,
          openingStock: plan.newOpeningStock,
          restockedQty: plan.newRestockedQty,
        })),
    ];

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.ALLOCATION_CORRECT,
        entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
        entityId: allocationId,
        reason,
        before: {
          status: allocation.status,
          shiftId: allocation.shiftId,
          shiftStatus: shift.status,
          items: beforeItems,
          kitchenRestored: [],
          kitchenDeducted: [],
        },
        after: {
          status: allocation.status,
          shiftId: allocation.shiftId,
          shiftStatus: shift.status,
          resolveNote: reason,
          correctedAt: now.toISOString(),
          correctedById: actorId,
          items: afterItems,
          kitchenRestored,
          kitchenDeducted,
        },
      },
      tx,
    );

    return {
      id: allocationId,
      status: allocation.status,
      shiftId: allocation.shiftId,
      correctedAt: now.toISOString(),
      reason,
      items: changedPlans.map((plan) => ({
        productId: plan.productId,
        productName: plan.productName,
        oldQty: plan.oldEffectiveQty,
        newQty: plan.newQty,
        delta: plan.delta,
        totalShiftQty: plan.newOpeningStock + plan.newRestockedQty,
      })),
    };
  });
}
