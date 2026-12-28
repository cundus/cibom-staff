import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  products,
  rawMaterials,
  restockMaterialItems,
  restockRequests,
  shiftStock,
  shifts,
  stockAllocationItems,
  stockAllocations,
} from "@/db/schema";
import { isProductAllowedForBusinessUnit } from "@/lib/business-units";
import { jakartaDateKey } from "@/lib/format";
import type {
  restockConfirmSchema,
  restockRejectSchema,
  restockRequestCreateSchema,
  restockSendSchema,
} from "@/lib/validation";
import { isActiveShiftMember, lockOpenShift } from "@/queries/shifts";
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
import { deductKitchenStockFifo } from "./production-batches";
import {
  lockWarehouseMaterials,
  moveWarehouseMaterial,
} from "./warehouse-stock";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type RestockRequestInput = z.infer<typeof restockRequestCreateSchema>;
type RestockSendInput = z.infer<typeof restockSendSchema>;
type RestockRejectInput = z.infer<typeof restockRejectSchema>;
type RestockConfirmInput = z.infer<typeof restockConfirmSchema>;

const DEFAULT_REQUEST_REASON = "Staff meminta restock tengah shift";
const DEFAULT_SEND_REASON = "Admin mengirim restock tengah shift";
const DEFAULT_CONFIRM_REASON = "Staff menerima kiriman restock";

type ShiftBranchUnit = {
  businessUnitId: string | null;
  businessUnitName: string | null;
};

/** Unit usaha cabang pemilik shift, untuk isolasi produk restock (M03). */
async function loadShiftBranchUnit(
  tx: Transaction,
  branchId: string,
): Promise<ShiftBranchUnit> {
  const [branch] = await tx
    .select({
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(branches)
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(eq(branches.id, branchId))
    .limit(1);

  return branch ?? { businessUnitId: null, businessUnitName: null };
}

/**
 * Ambil snapshot produk aktif + kategori/harga/HPP. Produk duplikat ditolak
 * agar qty tidak ambigu. Dipakai request staff maupun kiriman admin.
 * Bila unit usaha shift diketahui, produk wajib kompatibel (M03).
 */
async function loadRestockProducts(
  tx: Transaction,
  items: { productId: string }[],
  target?: ShiftBranchUnit,
) {
  const uniqueIds = [...new Set(items.map((item) => item.productId))];
  if (uniqueIds.length !== items.length) {
    throw new ServiceError("Ada produk yang dipilih lebih dari sekali.", 400, {
      items: "Gabungkan jumlah produk yang sama",
    });
  }
  if (uniqueIds.length === 0) return [];

  const rows = await tx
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
      category: product.category,
      unitPrice: product.sellPrice,
      unitHpp: product.hpp,
    };
  });
}

/**
 * Ambil snapshot barang pendukung (bukan bahan khusus dapur) yang boleh
 * dikirim ke gerobak dan sesuai unit usaha cabang.
 */
async function loadRestockMaterials(
  tx: Transaction,
  items: { rawMaterialId: string }[],
  target?: ShiftBranchUnit,
) {
  const uniqueIds = [...new Set(items.map((item) => item.rawMaterialId))];
  if (uniqueIds.length !== items.length) {
    throw new ServiceError("Ada barang yang dipilih lebih dari sekali.", 400, {
      materials: "Gabungkan jumlah barang yang sama",
    });
  }
  if (uniqueIds.length === 0) return [];

  const rows = await tx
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
    .where(inArray(rawMaterials.id, uniqueIds));

  if (rows.length !== uniqueIds.length) {
    throw new ServiceError(
      "Sebagian barang tidak ditemukan, nonaktif, atau datanya belum lengkap.",
      400,
      { materials: "Muat ulang halaman lalu coba lagi" },
    );
  }

  const byId = new Map(rows.map((row) => [row.id, row]));
  return items.map((item) => {
    const material = byId.get(item.rawMaterialId)!;
    if (!material.isActive || !material.isComplete) {
      throw new ServiceError(
        `${material.name} tidak aktif atau datanya belum lengkap.`,
        400,
        { materials: "Pilih barang lain" },
      );
    }
    if (material.usedIn === "KITCHEN") {
      throw new ServiceError(
        `${material.name} hanya untuk dapur dan tidak bisa dikirim ke gerobak.`,
        400,
      );
    }
    if (
      target?.businessUnitId &&
      !isProductAllowedForBusinessUnit(
        material.businessUnitId,
        target.businessUnitId,
      )
    ) {
      throw new ServiceError(
        `${material.name} bukan barang untuk gerobak cabang ini.`,
        400,
      );
    }
    return material;
  });
}

/**
 * Staff meminta restock selama shift OPEN yang diikutinya (arah 1, H05). Item
 * disimpan sebagai JSONB snapshot agar admin melihat nama yang sama walau
 * master berubah.
 */
export async function createRestockRequest(
  shiftId: string,
  input: RestockRequestInput,
  staffId: string,
) {
  return db.transaction(async (tx) => {
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError(
        "Shift tidak ditemukan atau sudah ditutup. Muat ulang halaman.",
        409,
      );
    }

    const branchUnit = await loadShiftBranchUnit(tx, shift.branchId);
    const productsSnapshot = await loadRestockProducts(
      tx,
      input.items,
      branchUnit,
    );
    const materialRows = await loadRestockMaterials(
      tx,
      input.materials,
      branchUnit,
    );
    const items = productsSnapshot.map((product, index) => ({
      productId: product.productId,
      productName: product.productName,
      requestedQty: input.items[index].requestedQty,
    }));
    const materials = materialRows.map((material, index) => ({
      rawMaterialId: material.id,
      materialName: material.name,
      category: material.category,
      purchaseUnit: material.purchaseUnit,
      usageUnit: material.usageUnit,
      conversionFactor: material.conversionFactor,
      businessUnitId: material.businessUnitId,
      requestedQty: input.materials[index].requestedQty,
    }));

    const [request] = await tx
      .insert(restockRequests)
      .values({
        shiftId,
        requestedById: staffId,
        items,
        materials,
        note: input.note ?? null,
        status: "PENDING",
      })
      .returning({
        id: restockRequests.id,
        shiftId: restockRequests.shiftId,
        status: restockRequests.status,
        note: restockRequests.note,
        createdAt: restockRequests.createdAt,
      });

    await recordAudit(
      {
        actorId: staffId,
        action: AUDIT_ACTIONS.RESTOCK_REQUEST_CREATE,
        entityType: AUDIT_ENTITY_TYPES.RESTOCK_REQUEST,
        entityId: request.id,
        reason: input.note?.trim() || DEFAULT_REQUEST_REASON,
        before: {},
        after: {
          shiftId,
          status: request.status,
          note: request.note,
          itemCount: items.length + materials.length,
          items,
          materials,
        },
      },
      tx,
    );

    return {
      id: request.id,
      shiftId: request.shiftId,
      status: request.status,
      note: request.note,
      items,
      materials,
      createdAt: request.createdAt.toISOString(),
    };
  });
}

/**
 * Admin mengirim restock ke shift OPEN (arah 2, H05). Alokasi dibuat bertipe
 * `RESTOCK` dengan snapshot harga/HPP. Bila `requestId` diisi, request staff
 * ditandai FULFILLED dan ditautkan ke alokasi ini.
 */
export async function sendRestockAllocation(
  shiftId: string,
  input: RestockSendInput,
  adminId: string,
) {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
        branchId: shifts.branchId,
        staffId: shifts.staffId,
      })
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Restock hanya bisa dikirim ke shift yang masih berjalan (OPEN).",
        409,
      );
    }

    let requestId = input.requestId ?? null;
    if (!requestId) {
      // Kirim langsung tanpa requestId tetap ditautkan ke request PENDING bila
      // hanya ada satu, supaya request tidak tertinggal dan dikirim dua kali.
      const pendingRequests = await tx
        .select({ id: restockRequests.id })
        .from(restockRequests)
        .where(
          and(
            eq(restockRequests.shiftId, shiftId),
            eq(restockRequests.status, "PENDING"),
          ),
        )
        .orderBy(asc(restockRequests.createdAt))
        .for("update")
        .limit(2);
      if (pendingRequests.length > 1) {
        throw new ServiceError(
          "Ada beberapa request restock yang masih menunggu. Kirim dari salah satu request agar tidak dobel.",
          409,
        );
      }
      if (pendingRequests.length === 1) {
        requestId = pendingRequests[0].id;
      }
    }
    if (requestId) {
      const [request] = await tx
        .select()
        .from(restockRequests)
        .where(eq(restockRequests.id, requestId))
        .for("update")
        .limit(1);

      if (!request) {
        throw new ServiceError("Request restock tidak ditemukan.", 404);
      }
      if (request.shiftId !== shiftId) {
        throw new ServiceError(
          "Request restock ini bukan untuk shift yang dipilih.",
          409,
        );
      }
      if (request.status !== "PENDING") {
        throw new ServiceError(
          "Request restock ini sudah diproses sebelumnya.",
          409,
        );
      }
    }

    const branchUnit = await loadShiftBranchUnit(tx, shift.branchId);
    const productsSnapshot = await loadRestockProducts(
      tx,
      input.items,
      branchUnit,
    );
    const materialRows = await loadRestockMaterials(
      tx,
      input.materials,
      branchUnit,
    );
    // FIFO non-blocking: potong stok dapur yang tercatat, catat selisihnya.
    const fifoDeductions: {
      productId: string;
      productName: string;
      requestedQty: number;
      deductions: { batchId: string; qty: number }[];
      primaryBatchId: string | null;
      totalDeducted: number;
      shortfall: number;
    }[] = [];
    const items: ((typeof productsSnapshot)[number] & {
      allocatedQty: number;
      productionBatchId: string | null;
    })[] = [];
    const fifoPlans = await deductKitchenStockFifo(
      tx,
      productsSnapshot.map((product, index) => ({
        productId: product.productId,
        qty: input.items[index].allocatedQty,
      })),
    );

    for (const [index, product] of productsSnapshot.entries()) {
      const allocatedQty = input.items[index].allocatedQty;
      const fifo = fifoPlans[index];
      fifoDeductions.push({
        productId: product.productId,
        productName: product.productName,
        requestedQty: allocatedQty,
        deductions: fifo.deductions,
        primaryBatchId: fifo.primaryBatchId,
        totalDeducted: fifo.totalDeducted,
        shortfall: fifo.shortfall,
      });
      items.push({
        ...product,
        allocatedQty,
        productionBatchId: fifo.primaryBatchId,
      });
    }

    const [allocation] = await tx
      .insert(stockAllocations)
      .values({
        allocationDate: jakartaDateKey(),
        type: "RESTOCK",
        branchId: shift.branchId,
        staffId: shift.staffId,
        shiftId: shift.id,
        status: "PENDING",
        note: input.note ?? null,
        createdById: adminId,
      })
      .returning({
        id: stockAllocations.id,
        allocationDate: stockAllocations.allocationDate,
        type: stockAllocations.type,
        status: stockAllocations.status,
        shiftId: stockAllocations.shiftId,
        branchId: stockAllocations.branchId,
        staffId: stockAllocations.staffId,
        createdAt: stockAllocations.createdAt,
      });

    if (items.length > 0) {
      await tx.insert(stockAllocationItems).values(
        items.map((item) => ({
          allocationId: allocation.id,
          productId: item.productId,
          productionBatchId: item.productionBatchId,
          productName: item.productName,
          unitPrice: item.unitPrice,
          unitHpp: item.unitHpp,
          allocatedQty: item.allocatedQty,
        })),
      );
    }

    const lockedMaterials = await lockWarehouseMaterials(
      tx,
      materialRows.map((material) => material.id),
    );
    const materialItems = materialRows.map((material, index) => {
      const locked = lockedMaterials.get(material.id)!;
      return {
        rawMaterialId: material.id,
        materialName: material.name,
        sentQty: input.materials[index].allocatedQty,
        unitCostCents: locked.avgUnitCostCents,
        material: locked,
      };
    });
    for (const material of materialItems) {
      await moveWarehouseMaterial(tx, {
        material: material.material,
        qtyDelta: -material.sentQty,
        unitCostCents: material.unitCostCents,
        referenceType: "RESTOCK",
        referenceId: allocation.id,
        note: input.note?.trim() || DEFAULT_SEND_REASON,
        actorId: adminId,
      });
    }
    if (materialItems.length > 0) {
      await tx.insert(restockMaterialItems).values(
        materialItems.map((material) => ({
          allocationId: allocation.id,
          rawMaterialId: material.rawMaterialId,
          materialName: material.materialName,
          sentQty: material.sentQty,
          unitCostCents: material.unitCostCents,
        })),
      );
    }

    const handledAt = new Date();
    if (requestId) {
      await tx
        .update(restockRequests)
        .set({
          status: "FULFILLED",
          handledById: adminId,
          handledAt,
          handleNote: input.note ?? null,
          allocationId: allocation.id,
        })
        .where(eq(restockRequests.id, requestId));
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.RESTOCK_SEND,
        entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
        entityId: allocation.id,
        reason: input.note?.trim() || DEFAULT_SEND_REASON,
        before: requestId ? { requestId, requestStatus: "PENDING" } : {},
        after: {
          allocationId: allocation.id,
          type: allocation.type,
          status: allocation.status,
          shiftId: allocation.shiftId,
          branchId: allocation.branchId,
          staffId: allocation.staffId,
          requestId,
          itemCount: items.length + materialItems.length,
          items: items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            allocatedQty: item.allocatedQty,
            productionBatchId: item.productionBatchId,
          })),
          materials: materialItems.map((material) => ({
            rawMaterialId: material.rawMaterialId,
            materialName: material.materialName,
            sentQty: material.sentQty,
            unitCostCents: material.unitCostCents,
          })),
          fifoDeductions,
        },
      },
      tx,
    );

    return {
      id: allocation.id,
      allocationDate: allocation.allocationDate,
      type: allocation.type,
      status: allocation.status,
      shiftId: allocation.shiftId,
      branchId: allocation.branchId,
      staffId: allocation.staffId,
      note: input.note ?? null,
      requestId,
      createdAt: allocation.createdAt.toISOString(),
      itemCount: items.length + materialItems.length,
      items: items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        unitPrice: item.unitPrice,
        unitHpp: item.unitHpp,
        allocatedQty: item.allocatedQty,
        productionBatchId: item.productionBatchId,
      })),
      materials: materialItems.map((material) => ({
        rawMaterialId: material.rawMaterialId,
        materialName: material.materialName,
        sentQty: material.sentQty,
        unitCostCents: material.unitCostCents,
      })),
    };
  });
}

/** Admin menolak request restock dengan alasan wajib (H05). */
export async function rejectRestockRequest(
  requestId: string,
  input: RestockRejectInput,
  adminId: string,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(restockRequests)
      .where(eq(restockRequests.id, requestId))
      .for("update")
      .limit(1);

    if (!request) {
      throw new ServiceError("Request restock tidak ditemukan.", 404);
    }
    if (request.status !== "PENDING") {
      throw new ServiceError(
        "Request restock ini sudah diproses sebelumnya.",
        409,
      );
    }

    const handledAt = new Date();
    const [updated] = await tx
      .update(restockRequests)
      .set({
        status: "REJECTED",
        handledById: adminId,
        handledAt,
        handleNote: reason,
      })
      .where(eq(restockRequests.id, requestId))
      .returning({
        id: restockRequests.id,
        shiftId: restockRequests.shiftId,
        status: restockRequests.status,
      });

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.RESTOCK_REQUEST_REJECT,
        entityType: AUDIT_ENTITY_TYPES.RESTOCK_REQUEST,
        entityId: requestId,
        reason,
        before: {
          status: request.status,
          shiftId: request.shiftId,
          note: request.note,
          items: request.items,
          materials: request.materials,
        },
        after: {
          status: updated.status,
          handledById: adminId,
          handledAt: handledAt.toISOString(),
          handleNote: reason,
        },
      },
      tx,
    );

    return {
      id: updated.id,
      shiftId: updated.shiftId,
      status: updated.status,
      handledAt: handledAt.toISOString(),
      reason,
    };
  });
}

/**
 * Staff mengonfirmasi kiriman restock (H05). Angka yang masuk ke
 * `shift_stock.restocked_qty` SELALU angka admin; laporan selisih hanya
 * disimpan sampai admin menyetujuinya lewat `resolveAllocationDiscrepancy`.
 * Produk yang belum ada di shift dibuat sebagai baris baru dengan
 * `opening_stock = 0`.
 */
export async function confirmRestockAllocation(
  allocationId: string,
  input: RestockConfirmInput,
  staffId: string,
) {
  return db.transaction(async (tx) => {
    // Kunci shift lebih dulu, urutan yang sama dengan tutup shift, supaya tidak
    // saling menunggu saat satu orang menerima restock dan temannya menutup.
    await tx
      .select({ id: shifts.id })
      .from(shifts)
      .where(
        inArray(
          shifts.id,
          tx
            .select({ id: stockAllocations.shiftId })
            .from(stockAllocations)
            .where(eq(stockAllocations.id, allocationId)),
        ),
      )
      .for("update");

    const [allocation] = await tx
      .select()
      .from(stockAllocations)
      .where(eq(stockAllocations.id, allocationId))
      .for("update")
      .limit(1);

    if (!allocation) {
      throw new ServiceError("Kiriman restock tidak ditemukan.", 404);
    }
    if (allocation.type !== "RESTOCK") {
      throw new ServiceError(
        "Alokasi ini bukan kiriman restock tengah shift.",
        409,
      );
    }
    if (allocation.status !== "PENDING") {
      throw new ServiceError(
        "Kiriman restock ini sudah diterima atau diproses sebelumnya.",
        409,
      );
    }
    if (!allocation.shiftId) {
      throw new ServiceError(
        "Kiriman restock ini belum terhubung ke shift mana pun.",
        409,
      );
    }

    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
        branchId: shifts.branchId,
      })
      .from(shifts)
      .where(eq(shifts.id, allocation.shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift terkait restock ini tidak ditemukan.", 409);
    }
    if (
      shift.status === "OPEN" &&
      !(await isActiveShiftMember(tx, shift.id, staffId))
    ) {
      throw new ServiceError("Kiriman restock ini milik shift staff lain.", 403);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Shift sudah ditutup, jadi restock tidak bisa diterima lagi.",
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
      throw new ServiceError("Kiriman restock ini tidak memiliki item.", 409);
    }

    const branchUnit = await loadShiftBranchUnit(tx, shift.branchId);
    if (items.length > 0) {
      await assertStoredProductsAllowedForBusinessUnit(
        tx,
        items,
        branchUnit.businessUnitId,
        branchUnit.businessUnitName,
      );
    }

    const itemByProduct = new Map(items.map((item) => [item.productId, item]));
    const reportedByProduct = new Map<
      string,
      { reportedQty: number; note?: string }
    >();

    for (const discrepancy of input.discrepancies ?? []) {
      const item = itemByProduct.get(discrepancy.productId);
      if (!item) {
        throw new ServiceError(
          "Ada produk yang dilaporkan selisih tetapi tidak termasuk kiriman ini.",
          400,
          { discrepancies: "Periksa kembali produk yang dilaporkan" },
        );
      }
      if (reportedByProduct.has(discrepancy.productId)) {
        throw new ServiceError(
          `Produk ${item.productName} dilaporkan lebih dari sekali.`,
          400,
        );
      }
      reportedByProduct.set(discrepancy.productId, {
        reportedQty: discrepancy.reportedQty,
        note: discrepancy.note,
      });
    }

    const materialByRawId = new Map(
      materialItems.map((item) => [item.rawMaterialId, item]),
    );
    const reportedByMaterial = new Map<
      string,
      { reportedQty: number; note?: string }
    >();
    for (const discrepancy of input.materialDiscrepancies ?? []) {
      const item = materialByRawId.get(discrepancy.rawMaterialId);
      if (!item) {
        throw new ServiceError(
          "Ada barang pendukung yang dilaporkan selisih tetapi tidak termasuk kiriman ini.",
          400,
          { materialDiscrepancies: "Periksa kembali barang yang dilaporkan" },
        );
      }
      if (reportedByMaterial.has(discrepancy.rawMaterialId)) {
        throw new ServiceError(
          `Barang ${item.materialName} dilaporkan lebih dari sekali.`,
          400,
        );
      }
      reportedByMaterial.set(discrepancy.rawMaterialId, {
        reportedQty: discrepancy.reportedQty,
        note: discrepancy.note,
      });
    }

    const discrepancyEntries = items.filter((item) => {
      const reported = reportedByProduct.get(item.productId);
      return reported !== undefined && reported.reportedQty !== item.allocatedQty;
    });
    const materialDiscrepancyEntries = materialItems.filter((item) => {
      const reported = reportedByMaterial.get(item.rawMaterialId);
      return reported !== undefined && reported.reportedQty !== item.sentQty;
    });
    const hasDiscrepancy =
      discrepancyEntries.length > 0 || materialDiscrepancyEntries.length > 0;

    const stockRows = await tx
      .select({
        id: shiftStock.id,
        productId: shiftStock.productId,
        sortOrder: shiftStock.sortOrder,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shift.id))
      .for("update");

    const stockByProduct = new Map<
      string,
      (typeof stockRows)[number]
    >();
    for (const row of stockRows) {
      if (row.productId) stockByProduct.set(row.productId, row);
    }
    let nextSortOrder =
      stockRows.reduce((max, row) => Math.max(max, row.sortOrder), -1) + 1;

    const categoryRows =
      items.length === 0
        ? []
        : await tx
            .select({ id: products.id, category: products.category })
            .from(products)
            .where(
              inArray(
                products.id,
                items.map((item) => item.productId),
              ),
            );
    const categoryByProduct = new Map(
      categoryRows.map((row) => [row.id, row.category]),
    );

    const addedRows: {
      productId: string;
      productName: string;
      category: string;
      unitPrice: number;
      unitHpp: number;
      allocatedQty: number;
    }[] = [];

    for (const item of items) {
      const existing = stockByProduct.get(item.productId);
      if (existing) {
        await tx
          .update(shiftStock)
          .set({
            restockedQty: sql`${shiftStock.restockedQty} + ${item.allocatedQty}`,
          })
          .where(eq(shiftStock.id, existing.id));
      } else {
        await tx.insert(shiftStock).values({
          shiftId: shift.id,
          productId: item.productId,
          productName: item.productName,
          category: categoryByProduct.get(item.productId) ?? "Lainnya",
          unitPrice: item.unitPrice,
          unitHpp: item.unitHpp,
          openingStock: 0,
          restockedQty: item.allocatedQty,
          sortOrder: nextSortOrder,
        });
        nextSortOrder += 1;
        addedRows.push({
          productId: item.productId,
          productName: item.productName,
          category: categoryByProduct.get(item.productId) ?? "Lainnya",
          unitPrice: item.unitPrice,
          unitHpp: item.unitHpp,
          allocatedQty: item.allocatedQty,
        });
      }
    }

    for (const [productId, reported] of reportedByProduct) {
      await tx
        .update(stockAllocationItems)
        .set({ reportedQty: reported.reportedQty })
        .where(
          and(
            eq(stockAllocationItems.allocationId, allocationId),
            eq(stockAllocationItems.productId, productId),
          ),
        );
    }
    for (const [rawMaterialId, reported] of reportedByMaterial) {
      await tx
        .update(restockMaterialItems)
        .set({ reportedQty: reported.reportedQty })
        .where(
          and(
            eq(restockMaterialItems.allocationId, allocationId),
            eq(restockMaterialItems.rawMaterialId, rawMaterialId),
          ),
        );
    }

    const receivedAt = new Date();
    const notes = [
      ...discrepancyEntries.map(
        (item) => reportedByProduct.get(item.productId)?.note?.trim(),
      ),
      ...materialDiscrepancyEntries.map(
        (item) => reportedByMaterial.get(item.rawMaterialId)?.note?.trim(),
      ),
    ].filter((note): note is string => Boolean(note));
    const discrepancyNote = hasDiscrepancy
      ? notes.join("; ") || "Laporan selisih terima restock"
      : null;

    await tx
      .update(stockAllocations)
      .set({
        status: hasDiscrepancy ? "DISCREPANCY" : "RECEIVED",
        receivedById: staffId,
        receivedAt,
        discrepancyNote,
        updatedAt: receivedAt,
      })
      .where(eq(stockAllocations.id, allocationId));

    await recordAudit(
      {
        actorId: staffId,
        action: AUDIT_ACTIONS.RESTOCK_CONFIRM,
        entityType: AUDIT_ENTITY_TYPES.STOCK_ALLOCATION,
        entityId: allocationId,
        reason: discrepancyNote ?? DEFAULT_CONFIRM_REASON,
        before: {
          status: allocation.status,
          shiftId: shift.id,
          items: items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            allocatedQty: item.allocatedQty,
            reportedQty: item.reportedQty,
          })),
          materials: materialItems.map((item) => ({
            rawMaterialId: item.rawMaterialId,
            materialName: item.materialName,
            sentQty: item.sentQty,
            reportedQty: item.reportedQty,
          })),
        },
        after: {
          status: hasDiscrepancy ? "DISCREPANCY" : "RECEIVED",
          receivedAt: receivedAt.toISOString(),
          receivedById: staffId,
          discrepancyNote,
          addedProducts: addedRows.map((row) => ({
            productId: row.productId,
            productName: row.productName,
            allocatedQty: row.allocatedQty,
          })),
          items: items.map((item) => ({
            productId: item.productId,
            productName: item.productName,
            allocatedQty: item.allocatedQty,
            reportedQty: reportedByProduct.get(item.productId)?.reportedQty ?? null,
          })),
          materials: materialItems.map((item) => ({
            rawMaterialId: item.rawMaterialId,
            materialName: item.materialName,
            sentQty: item.sentQty,
            reportedQty:
              reportedByMaterial.get(item.rawMaterialId)?.reportedQty ?? null,
          })),
        },
      },
      tx,
    );

    const finalStock = await tx
      .select({
        id: shiftStock.id,
        productId: shiftStock.productId,
        productName: shiftStock.productName,
        category: shiftStock.category,
        unitPrice: shiftStock.unitPrice,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
        wasteQty: shiftStock.wasteQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shift.id))
      .orderBy(asc(shiftStock.sortOrder));

    return {
      allocation: {
        id: allocationId,
        status: hasDiscrepancy ? ("DISCREPANCY" as const) : ("RECEIVED" as const),
        shiftId: shift.id,
        receivedAt: receivedAt.toISOString(),
      },
      items: items.map((item) => ({
        productId: item.productId,
        productName: item.productName,
        allocatedQty: item.allocatedQty,
        reportedQty: reportedByProduct.get(item.productId)?.reportedQty ?? null,
        isNewProduct: addedRows.some((row) => row.productId === item.productId),
      })),
      materials: materialItems.map((item) => ({
        rawMaterialId: item.rawMaterialId,
        materialName: item.materialName,
        sentQty: item.sentQty,
        reportedQty:
          reportedByMaterial.get(item.rawMaterialId)?.reportedQty ?? null,
      })),
      stock: finalStock.map((row) => ({
        ...row,
        remaining: Math.max(
          0,
          row.openingStock + row.restockedQty - row.soldQty,
        ),
      })),
    };
  });
}
