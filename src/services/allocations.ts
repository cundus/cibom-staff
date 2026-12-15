import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  products,
  shiftStock,
  shifts,
  stockAllocationItems,
  stockAllocations,
  users,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import type {
  stockAllocationCancelSchema,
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

type CreateAllocationInput = z.infer<typeof stockAllocationCreateSchema>;
type OverrideAllocationInput = z.infer<typeof stockAllocationOverrideSchema>;
type CancelAllocationInput = z.infer<typeof stockAllocationCancelSchema>;
type ResolveAllocationInput = z.infer<typeof stockAllocationResolveSchema>;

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
async function assertAllocationTargets(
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
async function loadProductSnapshots(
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

/** {@link createStockAllocation} di dalam transaksi pemanggil. */
export async function createStockAllocationTx(
  tx: Transaction,
  input: CreateAllocationInput,
  actorId: string,
) {
  const allocationDate = input.allocationDate ?? jakartaDateKey();
  const branchId = input.branchId ?? null;
  const staffId = input.staffId ?? null;

  const target = await assertAllocationTargets(tx, branchId, staffId);
  const snapshots = await loadProductSnapshots(tx, input.items, target);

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
  })[] = [];
  for (const item of snapshots) {
    const fifo = await deductKitchenStockFifo(
      tx,
      item.productId,
      item.allocatedQty,
    );
    fifoDeductions.push({
      productId: item.productId,
      productName: item.productName,
      requestedQty: item.allocatedQty,
      deductions: fifo.deductions,
      primaryBatchId: fifo.primaryBatchId,
      totalDeducted: fifo.totalDeducted,
      shortfall: fifo.shortfall,
    });
    items.push({ ...item, productionBatchId: fifo.primaryBatchId });
  }

  const [allocation] = await tx
    .insert(stockAllocations)
    .values({
      allocationDate,
      type: "INITIAL",
      branchId,
      staffId,
      status: "PENDING",
      note: input.note ?? null,
      createdById: actorId,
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
        allocatedQty: stockAllocationItems.allocatedQty,
        reportedQty: stockAllocationItems.reportedQty,
        approvedQty: stockAllocationItems.approvedQty,
      })
      .from(stockAllocationItems)
      .where(eq(stockAllocationItems.allocationId, id));

    let nextItems = beforeItems;
    if (input.items) {
      const snapshots = await loadProductSnapshots(tx, input.items, target);
      await tx
        .delete(stockAllocationItems)
        .where(eq(stockAllocationItems.allocationId, id));
      await tx.insert(stockAllocationItems).values(
        snapshots.map((item) => ({
          allocationId: id,
          ...item,
        })),
      );
      nextItems = snapshots.map((item) => ({
        ...item,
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
  actorId: string,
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
      productName: stockAllocationItems.productName,
      allocatedQty: stockAllocationItems.allocatedQty,
    })
    .from(stockAllocationItems)
    .where(eq(stockAllocationItems.allocationId, id))
    .for("update");

  const restoredBatches: {
    productId: string;
    productName: string;
    batchId: string;
    batchCode: string;
    restoredQty: number;
  }[] = [];
  for (const item of items) {
    if (!item.productionBatchId) continue;
    const restored = await restoreKitchenBatchQty(
      tx,
      item.productionBatchId,
      item.allocatedQty,
    );
    if (restored) {
      restoredBatches.push({
        productId: item.productId,
        productName: item.productName,
        batchId: restored.id,
        batchCode: restored.batchCode,
        restoredQty: restored.addedQty,
      });
    }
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
    if (items.length === 0) {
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

    for (const change of changes) {
      await tx
        .update(shiftStock)
        .set({
          openingStock: change.newOpeningStock,
          restockedQty: change.newRestockedQty,
        })
        .where(eq(shiftStock.id, change.stock.id));

      await tx
        .update(stockAllocationItems)
        .set({ approvedQty: change.newQty })
        .where(eq(stockAllocationItems.id, change.item.id));
    }

    const resolvedAt = new Date();
    const resolveNote =
      input.note ??
      (input.decision === "APPROVE_STAFF"
        ? "Menyetujui angka fisik staf"
        : "Mempertahankan angka admin");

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
    };
  });
}
