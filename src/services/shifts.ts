import { and, asc, eq, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  expenseCategories,
  productionBatches,
  products,
  restockRequests,
  shiftExpenses,
  shiftStock,
  shifts,
  stockAllocationItems,
  stockAllocations,
  transactions,
  users,
} from "@/db/schema";
import { effectiveExpenseLimit, OVER_CASH_MIN_AMOUNT } from "@/lib/expense-rules";
import { formatRupiah, jakartaDateKey } from "@/lib/format";
import { generateReturnBatchCode } from "@/lib/inventory";
import { isProofKeyInFolder } from "@/lib/proof-image";
import { calculateExpectedCash, shiftActivityKey } from "@/lib/shift-cash";
import type {
  closeShiftSchema,
  completeShiftSchema,
  forceCloseShiftSchema,
  openShiftSchema,
  settlementReopenSchema,
  settlementReviewSchema,
  shiftCancelSchema,
  shiftExpenseSchema,
  shiftReopenSchema,
} from "@/lib/validation";
import { isWageCategoryName, looksLikeDailyWage } from "@/lib/wages";
import { getActiveExpenseCategory } from "@/queries/expenses";
import { shiftIncomplete } from "@/queries/shared";
import { getShiftTotals, lockOpenShift } from "@/queries/shifts";
import { getShiftWages } from "@/queries/wages";
import { cancelStockAllocationTx } from "./allocations";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit, requireReversalReason } from "./audit";
import { assertProductsAllowedForBusinessUnit } from "./business-unit-products";
import { isUniqueViolation, ServiceError } from "./errors";
import { cancelShiftHandoversTx, releaseUnconfirmedHandoverTx } from "./handovers";
import {
  completeProductOnlyDelivery,
  receiveOutletDeliveryTx,
  recordShiftOutletRequest,
} from "./outlet-requests";
import {
  assertBranchFree,
  assertShiftCanReopen,
  findActiveShiftId,
  isBranchBusyViolation,
  isStaffBusyViolation,
} from "./shift-members";

type OpenShiftInput = z.infer<typeof openShiftSchema>;
type CloseShiftInput = z.infer<typeof closeShiftSchema>;
type ForceCloseShiftInput = z.infer<typeof forceCloseShiftSchema>;
type CompleteShiftInput = z.infer<typeof completeShiftSchema>;
type SettlementReviewInput = z.infer<typeof settlementReviewSchema>;
type ShiftExpenseInput = z.infer<typeof shiftExpenseSchema>;
type ShiftReopenInput = z.infer<typeof shiftReopenSchema>;
type ShiftCancelInput = z.infer<typeof shiftCancelSchema>;
type SettlementReopenInput = z.infer<typeof settlementReopenSchema>;

const ALREADY_OPEN =
  "Kamu masih punya shift yang berjalan. Tutup dulu sebelum membuka shift baru.";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Catat hasil cek barang pendukung yang dikirim bersama buka shift. */
async function receiveDeliveries(
  tx: Transaction,
  branchId: string,
  input: OpenShiftInput,
  staffId: string,
) {
  for (const delivery of input.deliveries ?? []) {
    await receiveOutletDeliveryTx(tx, branchId, delivery, staffId);
  }
}

/**
 * Buka shift dari paket alokasi admin (H03). Baris alokasi dikunci supaya
 * tidak bisa dipakai dua staff sekaligus. Stok aktif SELALU memakai angka
 * admin (`allocatedQty`); laporan selisih hanya disimpan sebagai
 * `reportedQty` sampai admin menyetujuinya.
 */
async function openShiftFromAllocation(
  tx: Transaction,
  staffId: string,
  input: OpenShiftInput,
  allocationId: string,
) {
  const [allocation] = await tx
    .select()
    .from(stockAllocations)
    .where(eq(stockAllocations.id, allocationId))
    .for("update")
    .limit(1);

  if (!allocation) {
    throw new ServiceError("Paket alokasi stok tidak ditemukan.", 404);
  }
  if (allocation.status !== "PENDING") {
    throw new ServiceError(
      "Paket alokasi stok ini sudah dipakai, dibatalkan, atau sedang menunggu resolusi.",
      409,
    );
  }
  if (allocation.type !== "INITIAL") {
    throw new ServiceError(
      "Alokasi ini adalah kiriman restock, bukan paket buka shift.",
      409,
    );
  }
  if (allocation.staffId && allocation.staffId !== staffId) {
    throw new ServiceError("Paket alokasi stok ini milik staff lain.", 403);
  }

  // Pintu 2: cabang yang belum ditentukan admin dilengkapi dari pilihan staff.
  const branchId = allocation.branchId ?? input.branchId ?? null;
  if (!branchId) {
    throw new ServiceError("Pilih cabang tempat shift ini dibuka.", 400, {
      branchId: "Pilih cabang",
    });
  }
  if (allocation.branchId && input.branchId && allocation.branchId !== input.branchId) {
    throw new ServiceError(
      "Paket alokasi ini sudah terkunci untuk cabang lain.",
      409,
    );
  }

  await assertBranchFree(tx, branchId);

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
    throw new ServiceError("Cabang tidak ditemukan atau sudah nonaktif.", 400);
  }

  const items = await tx
    .select({
      id: stockAllocationItems.id,
      productId: stockAllocationItems.productId,
      productName: stockAllocationItems.productName,
      unitPrice: stockAllocationItems.unitPrice,
      unitHpp: stockAllocationItems.unitHpp,
      allocatedQty: stockAllocationItems.allocatedQty,
      category: products.category,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(stockAllocationItems)
    .leftJoin(products, eq(products.id, stockAllocationItems.productId))
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .where(eq(stockAllocationItems.allocationId, allocationId))
    .orderBy(asc(stockAllocationItems.productName));
  if (items.length === 0) {
    throw new ServiceError("Paket alokasi ini tidak memiliki item stok.", 409);
  }

  assertProductsAllowedForBusinessUnit(
    items.map((item) => ({
      productId: item.productId,
      productName: item.productName,
      businessUnitId: item.businessUnitId,
      businessUnitName: item.businessUnitName,
    })),
    branch.businessUnitId,
    branch.businessUnitName,
  );

  const itemByProduct = new Map(items.map((item) => [item.productId, item]));
  const reportedByProduct = new Map<
    string,
    { reportedQty: number; note?: string }
  >();
  for (const discrepancy of input.discrepancies ?? []) {
    const item = itemByProduct.get(discrepancy.productId);
    if (!item) {
      throw new ServiceError(
        "Ada produk yang dilaporkan selisih tetapi tidak termasuk paket alokasi.",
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

  const discrepancyEntries = items.filter((item) => {
    const reported = reportedByProduct.get(item.productId);
    return reported !== undefined && reported.reportedQty !== item.allocatedQty;
  });
  const hasDiscrepancy = discrepancyEntries.length > 0;

  const [shift] = await tx
    .insert(shifts)
    .values({
      staffId,
      branchId,
      // Tidak ada modal kas harian (keputusan pemilik 29 Des 2026).
      openingCash: 0,
      status: "OPEN",
      isFallbackAllocation: false,
    })
    .returning({ id: shifts.id });

  await tx.insert(shiftStock).values(
    items.map((item, index) => ({
      shiftId: shift.id,
      productId: item.productId,
      productName: item.productName,
      category: item.category ?? "Snack",
      // Snapshot dari alokasi admin, bukan dari request staff.
      unitPrice: item.unitPrice,
      unitHpp: item.unitHpp,
      // Aturan kunci: stok kasir tetap memakai angka admin.
      openingStock: item.allocatedQty,
      sortOrder: index,
    })),
  );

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

  const receivedAt = new Date();
  const notes = discrepancyEntries
    .map((item) => reportedByProduct.get(item.productId)?.note?.trim())
    .filter((note): note is string => Boolean(note));
  const discrepancyNote = hasDiscrepancy
    ? notes.join("; ") || "Laporan selisih terima staff"
    : null;

  await tx
    .update(stockAllocations)
    .set({
      branchId,
      staffId,
      shiftId: shift.id,
      status: hasDiscrepancy ? "DISCREPANCY" : "RECEIVED",
      receivedById: staffId,
      receivedAt,
      discrepancyNote,
      updatedAt: receivedAt,
    })
    .where(eq(stockAllocations.id, allocationId));
  await completeProductOnlyDelivery(tx, { allocationId, branchId }, staffId);
  await receiveDeliveries(tx, branchId, input, staffId);

  return shift.id;
}

/**
 * Buka shift baru untuk staff. Barang selalu berasal dari paket alokasi: yang
 * sudah disetujui (`allocationId`), atau catatan serah terima staff yang belum
 * sempat dicek dapur (`handoverId`). Yang kedua tetap memotong stok dapur dan
 * ditandai ke admin, supaya jualan tidak pernah menunggu persetujuan.
 *
 * Satu staff hanya boleh ikut satu shift OPEN dan satu cabang hanya boleh punya
 * satu shift OPEN (dijaga juga oleh partial unique index); orang kedua memakai
 * `joinShift`.
 */
export async function openShift(staffId: string, input: OpenShiftInput) {
  try {
    return await db.transaction(async (tx) => {
      if (await findActiveShiftId(tx, staffId)) {
        throw new ServiceError(ALREADY_OPEN, 409);
      }
      const allocationId =
        input.allocationId ??
        (input.handoverId
          ? await releaseUnconfirmedHandoverTx(tx, input.handoverId, staffId)
          : null);
      if (!allocationId) {
        throw new ServiceError("Catat dulu barang yang dibawa dari dapur.", 400);
      }
      return openShiftFromAllocation(tx, staffId, input, allocationId);
    });
  } catch (error) {
    // Dua permintaan bersamaan lolos pengecekan di atas lalu ditahan index;
    // unique violation lain adalah bug dan dibiarkan jadi 500 agar tercatat.
    if (isStaffBusyViolation(error)) {
      throw new ServiceError(ALREADY_OPEN, 409);
    }
    if (isBranchBusyViolation(error)) {
      throw new ServiceError(
        "Cabang ini baru saja dibuka orang lain. Muat ulang halaman untuk bergabung.",
        409,
      );
    }
    throw error;
  }
}

/**
 * Batalkan request restock dan kiriman restock yang masih PENDING saat shift
 * ditutup/dibatalkan agar tidak tertinggal di antrian admin.
 */
export async function cancelPendingRestocksForShift(
  tx: Transaction,
  shiftId: string,
  /** `null` bila ditutup sistem. */
  actorId: string | null,
  note: string,
) {
  const now = new Date();
  await tx
    .update(restockRequests)
    .set({
      status: "CANCELLED",
      handledById: actorId,
      handledAt: now,
      handleNote: note,
    })
    .where(
      and(
        eq(restockRequests.shiftId, shiftId),
        eq(restockRequests.status, "PENDING"),
      ),
    );

  // Batalkan lewat service alokasi agar qty FIFO dapur yang sudah dipotong
  // saat kiriman dibuat dikembalikan ke batch asal + tercatat di audit log.
  const pendingAllocations = await tx
    .select({ id: stockAllocations.id })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.shiftId, shiftId),
        eq(stockAllocations.type, "RESTOCK"),
        eq(stockAllocations.status, "PENDING"),
      ),
    )
    .for("update");
  for (const allocation of pendingAllocations) {
    await cancelStockAllocationTx(tx, allocation.id, actorId, {
      reason: note,
    });
  }
}

/**
 * Kembalikan barang shift yang dibatalkan ke stok asalnya, supaya mencatat
 * ulang barang yang sama tidak memotong stok dua kali. Dilewati bila sisanya
 * sudah pernah diretur, yaitu shift lama yang dibuka kembali.
 */
async function returnCancelledShiftGoods(
  tx: Transaction,
  shiftId: string,
  adminId: string,
) {
  const [returned] = await tx
    .select({ id: productionBatches.id })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.status, "ACTIVE"),
        eq(productionBatches.sourceShiftId, shiftId),
      ),
    )
    .limit(1);
  if (returned) return false;

  const received = await tx
    .select({ id: stockAllocations.id })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.shiftId, shiftId),
        ne(stockAllocations.status, "CANCELLED"),
      ),
    )
    .orderBy(asc(stockAllocations.id));
  const reason = "Barang kembali karena shift dibatalkan";
  for (const allocation of received) {
    await cancelStockAllocationTx(
      tx,
      allocation.id,
      adminId,
      { reason },
      { shiftCancelled: true },
    );
  }
  await cancelShiftHandoversTx(tx, shiftId, adminId, reason);
  return true;
}

function assertWasteExplained(
  input: Pick<CloseShiftInput, "stockCounts" | "notes">,
) {
  if (
    input.stockCounts?.some((item) => item.wasteQty > 0) &&
    !input.notes?.trim()
  ) {
    throw new ServiceError(
      "Tulis catatan shift untuk menjelaskan barang rusak/waste.",
      400,
      { notes: "Wajib diisi bila ada waste" },
    );
  }
}

/**
 * Simpan hitungan fisik saat tutup shift. Kurang dari sisa boleh (tercatat
 * sebagai selisih). Lebih dari sisa biasanya salah ketik, jadi hanya diterima
 * bila dikonfirmasi dan ada catatannya; kantor memeriksanya di setoran.
 */
async function saveStockCounts(
  tx: Transaction,
  stock: {
    id: string;
    productName: string;
    openingStock: number;
    restockedQty: number;
    soldQty: number;
  }[],
  input: Pick<
    CloseShiftInput,
    "stockCounts" | "stockExcessConfirmed" | "notes"
  >,
) {
  const counts = input.stockCounts ?? [];
  const stockById = new Map(stock.map((row) => [row.id, row]));
  const seenIds = new Set<string>();
  for (const item of counts) {
    const row = stockById.get(item.shiftStockId);
    if (!row || seenIds.has(item.shiftStockId)) {
      throw new ServiceError("Daftar stok fisik tidak sesuai dengan shift ini.", 400);
    }
    seenIds.add(item.shiftStockId);
    const remaining = row.openingStock + row.restockedQty - row.soldQty;
    if (item.physicalStock + item.wasteQty > remaining) {
      if (!input.stockExcessConfirmed) {
        throw new ServiceError(
          `Retur + rusak ${row.productName} lebih dari sisa ${remaining} pcs. Hitung ulang, lalu konfirmasi bila memang lebih.`,
          400,
        );
      }
      if (!input.notes?.trim()) {
        throw new ServiceError(
          "Tulis catatan shift untuk menjelaskan barang yang lebih.",
          400,
          { notes: "Wajib diisi bila barang lebih" },
        );
      }
    }
  }
  if (seenIds.size !== stock.length) {
    throw new ServiceError("Lengkapi hitung fisik untuk semua produk di shift ini.", 400);
  }
  if (counts.length === 0) return;
  const rows = counts.map(
    (item) =>
      sql`(${item.shiftStockId}::uuid, ${item.physicalStock}::int, ${item.wasteQty}::int)`,
  );
  await tx.execute(sql`
    update shift_stock
    set physical_stock = counted.physical_stock, waste_qty = counted.waste_qty
    from (values ${sql.join(rows, sql`, `)}) as counted(id, physical_stock, waste_qty)
    where shift_stock.id = counted.id
  `);
}

/**
 * Tutup shift: hitung ulang total dari transaksi & pengeluaran di bawah kunci
 * shift, simpan snapshot, dan hitung selisih kas fisik vs kas seharusnya.
 * Semua orang di shift itu boleh menutupnya. Bila ada catatan baru sejak layar
 * tutup dibuka, penutupan ditahan sekali agar uang dan barang dicek ulang;
 * layar lalu mengirim `activityKey` terbaru sehingga tidak pernah macet.
 */
export async function closeShift(
  shiftId: string,
  staffId: string,
  input: CloseShiftInput,
) {
  return db.transaction(async (tx) => {
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError(
        "Shift tidak ditemukan atau sudah ditutup sebelumnya.",
        409,
      );
    }

    const totals = await getShiftTotals(shiftId, tx);
    const existingStock = await tx
      .select({
        id: shiftStock.id,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shiftId));
    if (
      input.activityKey !== undefined &&
      input.activityKey !== shiftActivityKey(totals, existingStock)
    ) {
      throw new ServiceError(
        "Ada catatan baru di shift ini sejak layar ini dibuka. Angka sudah diperbarui. Cek ulang uang dan sisa barang, lalu tekan Tutup shift lagi.",
        409,
        { activityKey: "Catatan shift berubah" },
      );
    }
    const undecided = (await getShiftWages(shiftId, tx)).filter(
      (person) => person.status === "NONE" && person.rate !== null,
    );
    if (undecided.length > 0) {
      throw new ServiceError(
        `Uang harian ${undecided.map((person) => person.name).join(", ")} belum ditandai. Muat ulang halaman, lalu pilih Sudah diambil atau Tidak diambil.`,
        409,
        { wages: "Uang harian belum ditandai" },
      );
    }

    const expectedCash = calculateExpectedCash(
      shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );
    const cashDifference = input.closingCash - expectedCash;

    assertWasteExplained(input);

    if (input.stockCounts && input.stockCounts.length > 0) {
      await saveStockCounts(tx, existingStock, input);
    }

    const [updated] = await tx
      .update(shifts)
      .set({
        status: "CLOSED",
        closedAt: new Date(),
        closedById: staffId,
        closingCash: input.closingCash,
        expectedCash,
        cashDifference,
        settlementStatus: "PENDING",
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
        notes: input.notes || null,
      })
      .where(and(eq(shifts.id, shiftId), eq(shifts.status, "OPEN")))
      .returning({ id: shifts.id });

    if (!updated) {
      throw new ServiceError("Shift baru saja ditutup. Muat ulang halaman.", 409);
    }

    await cancelPendingRestocksForShift(
      tx,
      shiftId,
      staffId,
      "Otomatis dibatalkan karena shift sudah ditutup.",
    );
    if (input.outletRequest) {
      await recordShiftOutletRequest(tx, shift, input.outletRequest, staffId);
    }

    return {
      shiftId,
      totalExpenses: totals.totalExpenses,
      totalSales: totals.totalSales,
      expectedCash,
      closingCash: input.closingCash,
      cashDifference,
    };
  });
}

/**
 * Batalkan shift yang salah dibuka (R08). Hanya shift OPEN yang belum punya
 * transaksi atau pengeluaran sama sekali. Barangnya kembali ke stok dapur dan
 * dicatat ulang lewat Serah terima; shift tetap tersimpan sebagai
 * CANCELLED agar tidak dihitung di laporan tapi masih bisa ditelusuri.
 */
export async function cancelShift(
  shiftId: string,
  adminId: string,
  input: ShiftCancelInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select()
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Hanya shift yang masih berjalan yang bisa dibatalkan.",
        409,
      );
    }

    const [transactionCount] = await tx
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(transactions)
      .where(eq(transactions.shiftId, shiftId));
    if ((transactionCount?.count ?? 0) > 0) {
      throw new ServiceError(
        "Shift sudah punya transaksi. Tutup shift atau batalkan transaksinya dulu.",
        409,
      );
    }

    const [expenseCount] = await tx
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.shiftId, shiftId));
    if ((expenseCount?.count ?? 0) > 0) {
      throw new ServiceError(
        "Shift sudah punya catatan pengeluaran. Batalkan pengeluarannya dulu.",
        409,
      );
    }

    const cancelledAt = new Date();
    const [updated] = await tx
      .update(shifts)
      .set({
        status: "CANCELLED",
        cancelledAt,
        cancelledById: adminId,
        cancelReason: reason,
      })
      .where(and(eq(shifts.id, shiftId), eq(shifts.status, "OPEN")))
      .returning({ id: shifts.id });

    if (!updated) {
      throw new ServiceError("Shift ini baru saja diproses.", 409);
    }

    await cancelPendingRestocksForShift(
      tx,
      shiftId,
      adminId,
      "Otomatis dibatalkan karena shift dibatalkan.",
    );
    const goodsReturned = await returnCancelledShiftGoods(tx, shiftId, adminId);

    const stock = await tx
      .select({
        id: shiftStock.id,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        soldQty: shiftStock.soldQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shiftId));

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SHIFT_CANCEL,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason,
        before: {
          status: shift.status,
          branchId: shift.branchId,
          staffId: shift.staffId,
          openingCash: shift.openingCash,
          openedAt: shift.openedAt.toISOString(),
          stock,
        },
        after: {
          status: "CANCELLED",
          cancelledAt: cancelledAt.toISOString(),
          cancelledById: adminId,
          reason,
          goodsReturned,
        },
      },
      tx,
    );

    return {
      shiftId,
      status: "CANCELLED" as const,
      cancelledAt: cancelledAt.toISOString(),
    };
  });
}

/**
 * Tutup paksa shift yang masih OPEN oleh admin (AUDIT F05), mis. staff
 * berhenti mendadak atau tidak bisa menutup shift. Kas & stok dihitung admin,
 * lalu shift masuk antrian verifikasi setoran seperti penutupan biasa.
 */
export async function forceCloseShift(
  shiftId: string,
  adminId: string,
  input: ForceCloseShiftInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select()
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Hanya shift yang masih berjalan yang bisa ditutup paksa.",
        409,
      );
    }

    const totals = await getShiftTotals(shiftId, tx);
    const expectedCash = calculateExpectedCash(
      shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );
    const cashDifference = input.closingCash - expectedCash;

    assertWasteExplained(input);

    const stockBefore = await tx
      .select({
        id: shiftStock.id,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
        physicalStock: shiftStock.physicalStock,
        wasteQty: shiftStock.wasteQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shiftId));

    if (input.stockCounts && input.stockCounts.length > 0) {
      await saveStockCounts(tx, stockBefore, input);
    }

    const closedAt = new Date();
    const [updated] = await tx
      .update(shifts)
      .set({
        status: "CLOSED",
        closedAt,
        closedById: adminId,
        closingCash: input.closingCash,
        expectedCash,
        cashDifference,
        settlementStatus: "PENDING",
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
        notes: input.notes || null,
        forceClosedAt: closedAt,
        forceClosedById: adminId,
        forceCloseReason: reason,
      })
      .where(and(eq(shifts.id, shiftId), eq(shifts.status, "OPEN")))
      .returning({ id: shifts.id });

    if (!updated) {
      throw new ServiceError("Shift baru saja ditutup. Muat ulang halaman.", 409);
    }

    await cancelPendingRestocksForShift(
      tx,
      shiftId,
      adminId,
      "Otomatis dibatalkan karena shift ditutup paksa.",
    );

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SHIFT_FORCE_CLOSE,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason,
        before: {
          status: shift.status,
          branchId: shift.branchId,
          staffId: shift.staffId,
          openingCash: shift.openingCash,
          openedAt: shift.openedAt.toISOString(),
          totals: {
            totalSales: shift.totalSales,
            totalCashSales: shift.totalCashSales,
            totalQrisSales: shift.totalQrisSales,
            totalTransactions: shift.totalTransactions,
            totalItemsSold: shift.totalItemsSold,
          },
          stock: stockBefore,
        },
        after: {
          status: "CLOSED",
          settlementStatus: "PENDING",
          closedAt: closedAt.toISOString(),
          closingCash: input.closingCash,
          expectedCash,
          cashDifference,
          notes: input.notes || null,
          totals: {
            totalSales: totals.totalSales,
            totalCashSales: totals.totalCashSales,
            totalQrisSales: totals.totalQrisSales,
            totalTransactions: totals.totalTransactions,
            totalItemsSold: totals.totalItemsSold,
          },
          forceClosedAt: closedAt.toISOString(),
          forceClosedById: adminId,
          forceCloseReason: reason,
          reason,
        },
      },
      tx,
    );

    return {
      shiftId,
      status: "CLOSED" as const,
      closedAt: closedAt.toISOString(),
      totalExpenses: totals.totalExpenses,
      totalSales: totals.totalSales,
      expectedCash,
      closingCash: input.closingCash,
      cashDifference,
    };
  });
}

/**
 * Lengkapi shift yang ditutup sistem: admin mengisi uang tunai dan sisa barang
 * yang sebelumnya "belum diisi". Baru setelah ini selisih kas ada dan setoran
 * bisa diverifikasi. Barang boleh dikosongkan bila belum kembali; di setoran
 * tetap bertanda belum dihitung.
 */
export async function completeShift(
  shiftId: string,
  adminId: string,
  input: CompleteShiftInput,
) {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select({
        openingCash: shifts.openingCash,
        notes: shifts.notes,
        incomplete: shiftIncomplete,
      })
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);
    if (!shift) throw new ServiceError("Shift tidak ditemukan.", 404);
    if (!shift.incomplete) {
      throw new ServiceError(
        "Shift ini sudah dilengkapi atau tidak ditutup otomatis.",
        409,
      );
    }

    assertWasteExplained(input);
    const stock = await tx
      .select({
        id: shiftStock.id,
        productName: shiftStock.productName,
        openingStock: shiftStock.openingStock,
        restockedQty: shiftStock.restockedQty,
        soldQty: shiftStock.soldQty,
      })
      .from(shiftStock)
      .where(eq(shiftStock.shiftId, shiftId));
    if (input.stockCounts && input.stockCounts.length > 0) {
      await saveStockCounts(tx, stock, input);
    }

    const totals = await getShiftTotals(shiftId, tx);
    const expectedCash = calculateExpectedCash(
      shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );
    const cashDifference = input.closingCash - expectedCash;
    const notes = input.notes || shift.notes;
    await tx
      .update(shifts)
      .set({
        closingCash: input.closingCash,
        expectedCash,
        cashDifference,
        // Samakan dengan dasar hitung uangnya; penjualan bisa dikoreksi sejak
        // shift ditutup otomatis.
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
        notes,
        completedAt: new Date(),
        completedById: adminId,
      })
      .where(eq(shifts.id, shiftId));

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SHIFT_COMPLETE,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason: "Melengkapi shift yang ditutup otomatis",
        before: { closingCash: null, cashDifference: null, notes: shift.notes },
        after: {
          closingCash: input.closingCash,
          expectedCash,
          cashDifference,
          notes,
          stockCounts: input.stockCounts ?? null,
        },
      },
      tx,
    );
    return {
      shiftId,
      expectedCash,
      closingCash: input.closingCash,
      cashDifference,
    };
  });
}

/**
 * Buka kembali shift yang sudah ditutup agar admin bisa mengoreksi uang fisik,
 * stok fisik, atau transaksi yang salah (R03). Hanya boleh sebelum setoran
 * diverifikasi. Snapshot lama disimpan di audit log; hitungan stok fisik
 * dikosongkan supaya wajib dihitung ulang saat menutup kembali.
 */
export async function reopenShift(
  shiftId: string,
  adminId: string,
  input: ShiftReopenInput,
) {
  const reason = requireReversalReason(input.reason);

  try {
    return await db.transaction(async (tx) => {
      const [shift] = await tx
        .select()
        .from(shifts)
        .where(eq(shifts.id, shiftId))
        .for("update")
        .limit(1);

      if (!shift) {
        throw new ServiceError("Shift tidak ditemukan.", 404);
      }
      if (shift.status !== "CLOSED") {
        throw new ServiceError(
          "Shift ini masih berjalan atau sudah dibuka kembali.",
          409,
        );
      }
      if (shift.settlementStatus === "VERIFIED") {
        throw new ServiceError(
          "Setoran shift ini sudah diverifikasi dan tidak bisa dibuka kembali.",
          409,
        );
      }

      await assertShiftCanReopen(tx, shift);

      const stockBefore = await tx
        .select({
          id: shiftStock.id,
          productName: shiftStock.productName,
          openingStock: shiftStock.openingStock,
          restockedQty: shiftStock.restockedQty,
          soldQty: shiftStock.soldQty,
          physicalStock: shiftStock.physicalStock,
          wasteQty: shiftStock.wasteQty,
        })
        .from(shiftStock)
        .where(eq(shiftStock.shiftId, shiftId));

      const reopenedAt = new Date();
      const [updated] = await tx
        .update(shifts)
        .set({
          status: "OPEN",
          settlementStatus: null,
          settledById: null,
          settledAt: null,
          actualSettlement: null,
          settlementNote: null,
          closedAt: null,
          closedById: null,
          closingCash: null,
          expectedCash: null,
          cashDifference: null,
          reopenedAt,
          reopenedById: adminId,
          reopenReason: reason,
          reopenCount: sql`${shifts.reopenCount} + 1`,
          forceClosedAt: null,
          forceClosedById: null,
          forceCloseReason: null,
          autoClosedAt: null,
          completedAt: null,
          completedById: null,
        })
        .where(and(eq(shifts.id, shiftId), eq(shifts.status, "CLOSED")))
        .returning({
          id: shifts.id,
          reopenCount: shifts.reopenCount,
        });

      if (!updated) {
        throw new ServiceError("Shift ini baru saja dibuka kembali.", 409);
      }

      await tx
        .update(shiftStock)
        .set({ physicalStock: null, wasteQty: 0 })
        .where(eq(shiftStock.shiftId, shiftId));

      await recordAudit(
        {
          actorId: adminId,
          action: AUDIT_ACTIONS.SHIFT_REOPEN,
          entityType: AUDIT_ENTITY_TYPES.SHIFT,
          entityId: shiftId,
          reason,
          before: {
            status: shift.status,
            settlementStatus: shift.settlementStatus,
            closedAt: shift.closedAt?.toISOString() ?? null,
            closedById: shift.closedById,
            closingCash: shift.closingCash,
            expectedCash: shift.expectedCash,
            cashDifference: shift.cashDifference,
            actualSettlement: shift.actualSettlement,
            settlementNote: shift.settlementNote,
            settledAt: shift.settledAt?.toISOString() ?? null,
            settledById: shift.settledById,
            reopenCount: shift.reopenCount,
            forceClosedAt: shift.forceClosedAt?.toISOString() ?? null,
            forceClosedById: shift.forceClosedById,
            forceCloseReason: shift.forceCloseReason,
            autoClosedAt: shift.autoClosedAt?.toISOString() ?? null,
            totals: {
              totalSales: shift.totalSales,
              totalCashSales: shift.totalCashSales,
              totalQrisSales: shift.totalQrisSales,
              totalTransactions: shift.totalTransactions,
              totalItemsSold: shift.totalItemsSold,
            },
            stock: stockBefore,
          },
          after: {
            status: "OPEN",
            settlementStatus: null,
            closedAt: null,
            closingCash: null,
            expectedCash: null,
            cashDifference: null,
            reopenedAt: reopenedAt.toISOString(),
            reopenedById: adminId,
            reopenCount: updated.reopenCount,
            physicalStockCleared: true,
            forceClosedAt: null,
            forceClosedById: null,
            forceCloseReason: null,
            reason,
          },
        },
        tx,
      );

      return {
        shiftId,
        reopenedAt: reopenedAt.toISOString(),
        reopenCount: updated.reopenCount,
      };
    });
  } catch (error) {
    // Balapan dengan staff yang membuka shift baru: index satu-shift-OPEN
    // menangkapnya, jadi ubah jadi pesan 409 yang bisa dipahami admin.
    if (isStaffBusyViolation(error) || isBranchBusyViolation(error)) {
      throw new ServiceError(
        "Staff atau cabang ini baru saja memulai shift lain. Tutup shift tersebut dulu.",
        409,
      );
    }
    throw error;
  }
}

/**
 * Catat pengeluaran kas pada shift OPEN yang diikuti staff. Pengeluaran
 * baru berstatus PENDING sampai disetujui admin (AUDIT F01): tetap mengurangi
 * kas di laci, tapi belum mengurangi kewajiban setor final.
 */
export async function addShiftExpense(
  shiftId: string,
  staffId: string,
  input: ShiftExpenseInput,
  idempotencyKey: string | null = null,
) {
  return db.transaction(async (tx) => {
    // Use the same shift lock as sales and closing to prevent late expenses.
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan atau sudah ditutup.", 409);
    }

    // Kirim ulang request yang sama (mis. setelah timeout) harus mengembalikan
    // pengeluaran yang sudah tercatat, bukan membuat baris ganda.
    if (idempotencyKey) {
      const [existing] = await tx
        .select({
          id: shiftExpenses.id,
          shiftId: shiftExpenses.shiftId,
          categoryId: shiftExpenses.categoryId,
          categoryName: expenseCategories.name,
          createdByName: users.name,
          description: shiftExpenses.description,
          amount: shiftExpenses.amount,
          receiptPhotoKey: shiftExpenses.receiptPhotoKey,
          isAboveLimit: shiftExpenses.isAboveLimit,
          limitReason: shiftExpenses.limitReason,
          status: shiftExpenses.status,
          reviewNote: shiftExpenses.reviewNote,
          reviewedAt: shiftExpenses.reviewedAt,
          createdAt: shiftExpenses.createdAt,
        })
        .from(shiftExpenses)
        .leftJoin(users, eq(users.id, shiftExpenses.createdById))
        .leftJoin(
          expenseCategories,
          eq(expenseCategories.id, shiftExpenses.categoryId),
        )
        .where(
          and(
            eq(shiftExpenses.shiftId, shiftId),
            eq(shiftExpenses.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);

      if (existing) {
        return {
          expense: {
            ...existing,
            reviewedAt: existing.reviewedAt?.toISOString() ?? null,
            createdAt: existing.createdAt.toISOString(),
          },
          replayed: true,
        };
      }
    }

    const category = await getActiveExpenseCategory(input.categoryId);
    if (!category) {
      throw new ServiceError("Kategori tidak tersedia. Muat ulang halaman.", 400, {
        categoryId: "Pilih kategori lain",
      });
    }

    if (
      isWageCategoryName(category.name) ||
      looksLikeDailyWage(input.description)
    ) {
      throw new ServiceError(
        "Uang harian dicatat per nama di layar Tutup shift, supaya tidak tercatat dua kali.",
        400,
        { categoryId: "Uang harian dicatat per nama di layar Tutup shift." },
      );
    }

    const receiptPhotoKey = input.receiptPhotoKey ?? null;
    if (receiptPhotoKey && !isProofKeyInFolder(receiptPhotoKey, "expenses")) {
      throw new ServiceError("Foto struk pengeluaran tidak valid.", 400, {
        receiptPhotoKey: "Unggah ulang foto struk.",
      });
    }
    if (category.requireReceiptPhoto && !receiptPhotoKey) {
      throw new ServiceError("Kategori ini mewajibkan foto struk.", 400, {
        receiptPhotoKey: "Foto struk wajib diunggah.",
      });
    }

    const limit = effectiveExpenseLimit(category.maxAmount);
    const isAboveLimit = input.amount > limit;
    if (isAboveLimit && (!input.limitReason || input.limitReason.length < 5)) {
      throw new ServiceError(
        `Pengeluaran di atas batas wajar ${formatRupiah(limit)} wajib disertai alasan tambahan (min. 5 karakter).`,
        400,
        { limitReason: "Tulis alasan pengeluaran besar" },
      );
    }

    // Uang laci tidak mungkin keluar lebih banyak dari isinya: biasanya salah
    // ketik (mis. 700.000 untuk 70.000). Tetap boleh setelah staff memastikan.
    const totals = await getShiftTotals(shiftId, tx);
    const cashAfter =
      calculateExpectedCash(
        shift.openingCash,
        totals.totalCashSales,
        totals.totalExpenses,
      ) - input.amount;
    if (
      cashAfter < 0 &&
      input.amount >= OVER_CASH_MIN_AMOUNT &&
      !input.confirmOverCash
    ) {
      throw new ServiceError(
        `${formatRupiah(input.amount)} lebih besar dari uang tunai di laci. Cek lagi angka nolnya. Bila memang benar, centang lalu simpan lagi.`,
        400,
        { confirmOverCash: "Pastikan nominalnya sudah benar" },
      );
    }
    const [creator] = await tx
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, staffId))
      .limit(1);
    const [created] = await tx
      .insert(shiftExpenses)
      .values({
        shiftId,
        createdById: staffId,
        categoryId: input.categoryId,
        description: input.description,
        amount: input.amount,
        receiptPhotoKey,
        isAboveLimit,
        limitReason: isAboveLimit ? (input.limitReason ?? null) : null,
        idempotencyKey,
      })
      .returning();
    return {
      expense: {
        id: created.id,
        shiftId: created.shiftId,
        categoryId: created.categoryId,
        categoryName: category.name,
        createdByName: creator?.name ?? null,
        description: created.description,
        amount: created.amount,
        receiptPhotoKey: created.receiptPhotoKey,
        isAboveLimit: created.isAboveLimit,
        limitReason: created.limitReason,
        status: created.status,
        reviewNote: created.reviewNote,
        reviewedAt: null,
        createdAt: created.createdAt.toISOString(),
      },
      replayed: false,
    };
  });
}

/**
 * Verifikasi setoran kas aktual & serah-terima shift yang sudah ditutup oleh
 * admin (L13, AUDIT F04). Keputusan hanya bisa dilakukan setelah seluruh
 * pengeluaran dan transaksi QRIS di shift tersebut sudah selesai direview,
 * sehingga kewajiban setor final sudah pasti.
 */
export async function verifyShiftSettlement(
  shiftId: string,
  adminId: string,
  input: SettlementReviewInput,
  /** Terima massal: angka staff belum diketik ulang admin, jadi harus pas. */
  { requireExact = false }: { requireExact?: boolean } = {},
) {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
        branchId: shifts.branchId,
        openedAt: shifts.openedAt,
        openingCash: shifts.openingCash,
        settlementStatus: shifts.settlementStatus,
        actualSettlement: shifts.actualSettlement,
        settledAt: shifts.settledAt,
        settledById: shifts.settledById,
        settlementReceivedDate: shifts.settlementReceivedDate,
        settlementNote: shifts.settlementNote,
        incomplete: shiftIncomplete,
      })
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.incomplete) {
      throw new ServiceError(
        "Shift ini ditutup otomatis. Isi uang tunai dan sisa barangnya dulu sebelum memverifikasi setoran.",
        409,
      );
    }
    if (shift.status !== "CLOSED") {
      throw new ServiceError("Shift masih berjalan. Tutup shift terlebih dahulu.", 409);
    }
    if (shift.settlementStatus === "VERIFIED") {
      throw new ServiceError("Setoran shift ini sudah diverifikasi sebelumnya.", 409);
    }

    const totals = await getShiftTotals(shiftId, tx);
    if (totals.pendingExpenses > 0) {
      throw new ServiceError(
        "Masih ada pengeluaran yang menunggu persetujuan di shift ini. Proses dulu sebelum memverifikasi setoran.",
        409,
      );
    }
    if (totals.pendingQrisSales > 0) {
      throw new ServiceError(
        "Masih ada transaksi QRIS yang menunggu rekonsiliasi di shift ini. Cocokkan mutasi dulu sebelum memverifikasi setoran.",
        409,
      );
    }

    const finalObligation =
      calculateExpectedCash(
        shift.openingCash,
        totals.totalCashSales,
        totals.approvedExpenses,
      ) + totals.disputedQrisSales;

    if (requireExact && input.actualSettlement !== finalObligation) {
      throw new ServiceError(
        "Setoran ini ada selisih. Terima satu per satu dan ketik uang yang diterima.",
        409,
      );
    }
    if (input.actualSettlement !== finalObligation && !input.note?.trim()) {
      throw new ServiceError(
        "Tulis catatan untuk menjelaskan selisih antara setoran aktual dan kewajiban setor.",
        400,
        { note: "Wajib diisi bila setoran tidak pas" },
      );
    }

    const settledAt = new Date();
    const settlementReceivedDate = input.receivedDate ?? settledAt;

    const [updated] = await tx
      .update(shifts)
      .set({
        actualSettlement: input.actualSettlement,
        settlementStatus: "VERIFIED",
        settledById: adminId,
        settledAt,
        settlementReceivedDate,
        settlementNote: input.note?.trim() || null,
      })
      .where(
        and(eq(shifts.id, shiftId), eq(shifts.settlementStatus, "PENDING")),
      )
      .returning({
        id: shifts.id,
        actualSettlement: shifts.actualSettlement,
        settlementStatus: shifts.settlementStatus,
        settlementNote: shifts.settlementNote,
        settledAt: shifts.settledAt,
        settlementReceivedDate: shifts.settlementReceivedDate,
      });

    if (!updated) {
      throw new ServiceError("Setoran shift ini baru saja diproses.", 409);
    }

    // P06: sisa layak jual (physicalStock) dikembalikan ke stok dapur sebagai
    // batch retur. `productionDate` memakai openedAt agar batch ini lebih tua
    // dari produksi berikutnya dan keluar lebih dulu lewat FIFO.
    const kitchenReturns: {
      shiftId: string;
      returnedItemCount: number;
      returnedQty: number;
      skippedDuplicate: boolean;
      batches: {
        batchId: string;
        batchCode: string;
        productId: string;
        productName: string;
        qty: number;
      }[];
    } = {
      shiftId,
      returnedItemCount: 0,
      returnedQty: 0,
      skippedDuplicate: false,
      batches: [],
    };

    if (input.returnToKitchen !== false) {
      const [existingReturn] = await tx
        .select({ id: productionBatches.id })
        .from(productionBatches)
        .where(
          and(
            eq(productionBatches.status, "ACTIVE"),
            eq(productionBatches.sourceShiftId, shiftId),
          ),
        )
        .limit(1);

      if (existingReturn) {
        // Shift pernah di-reopen lalu diverifikasi ulang: jangan buat batch ganda.
        kitchenReturns.skippedDuplicate = true;
      } else {
        const returnRows = await tx
          .select({
            id: shiftStock.id,
            productId: shiftStock.productId,
            productName: shiftStock.productName,
            physicalStock: shiftStock.physicalStock,
            unitHpp: shiftStock.unitHpp,
          })
          .from(shiftStock)
          .where(
            and(
              eq(shiftStock.shiftId, shiftId),
              sql`${shiftStock.physicalStock} > 0`,
              sql`${shiftStock.productId} is not null`,
            ),
          )
          .orderBy(asc(shiftStock.sortOrder))
          .for("update");

        if (returnRows.length > 0) {
          const [branch] = await tx
            .select({ name: branches.name })
            .from(branches)
            .where(eq(branches.id, shift.branchId))
            .limit(1);
          const branchName = branch?.name ?? "cabang";
          const dateKey = jakartaDateKey(shift.openedAt);
          const note = `[RETUR-SHIFT:${shiftId}] Retur sisa layak jual dari cabang ${branchName}`;

          const returns = returnRows.flatMap((row) =>
            row.productId && row.physicalStock && row.physicalStock > 0
              ? [{ ...row, productId: row.productId, qty: row.physicalStock }]
              : [],
          );

          // Satu insert untuk semua produk. Bila ada kode batch yang bentrok,
          // semuanya diulang dengan kode baru.
          let batches: { id: string; batchCode: string; productId: string }[];
          for (let attempt = 1; ; attempt += 1) {
            try {
              batches = await tx.transaction((savepoint) =>
                savepoint
                  .insert(productionBatches)
                  .values(
                    returns.map((row) => ({
                      batchCode: generateReturnBatchCode(dateKey),
                      productId: row.productId,
                      productionDate: shift.openedAt,
                      qtyProduced: row.qty,
                      qtyRejected: 0,
                      qtyRemaining: row.qty,
                      totalMaterialCost: 0,
                      unitHpp: row.unitHpp,
                      note,
                      sourceShiftId: shiftId,
                      createdById: adminId,
                    })),
                  )
                  .returning({
                    id: productionBatches.id,
                    batchCode: productionBatches.batchCode,
                    productId: productionBatches.productId,
                  }),
              );
              break;
            } catch (error) {
              if (
                attempt < 3 &&
                isUniqueViolation(error, "production_batches_batch_code_unique")
              ) {
                continue;
              }
              throw error;
            }
          }

          // Produk unik per shift (`shift_stock_shift_product_unique`).
          const batchByProduct = new Map(
            batches.map((batch) => [batch.productId, batch]),
          );
          for (const row of returns) {
            const batch = batchByProduct.get(row.productId)!;
            kitchenReturns.batches.push({
              batchId: batch.id,
              batchCode: batch.batchCode,
              productId: row.productId,
              productName: row.productName,
              qty: row.qty,
            });
            kitchenReturns.returnedItemCount += 1;
            kitchenReturns.returnedQty += row.qty;
          }
        }
      }
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SETTLEMENT_VERIFY,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason: input.note?.trim() || "Verifikasi setoran shift",
        before: {
          settlementStatus: shift.settlementStatus,
          actualSettlement: shift.actualSettlement,
          settledAt: shift.settledAt?.toISOString() ?? null,
          settledById: shift.settledById,
          settlementReceivedDate:
            shift.settlementReceivedDate?.toISOString() ?? null,
          settlementNote: shift.settlementNote,
          finalObligation,
        },
        after: {
          settlementStatus: "VERIFIED",
          actualSettlement: updated.actualSettlement,
          settledAt: updated.settledAt?.toISOString() ?? null,
          settledById: adminId,
          settlementReceivedDate:
            updated.settlementReceivedDate?.toISOString() ?? null,
          settlementNote: updated.settlementNote,
          finalObligation,
          kitchenReturns,
        },
      },
      tx,
    );

    return {
      ...updated,
      finalObligation,
      settlementDifference: input.actualSettlement - finalObligation,
      settledAt: updated.settledAt?.toISOString() ?? null,
      settlementReceivedDate:
        updated.settlementReceivedDate?.toISOString() ?? null,
      kitchenReturns,
    };
  });
}

/**
 * Buka kembali setoran yang sudah `VERIFIED` agar nominalnya bisa dikoreksi
 * (R06). Shift kembali ke antrian setoran; nilai lama disimpan di audit log.
 */
export async function reopenSettlement(
  shiftId: string,
  adminId: string,
  input: SettlementReopenInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
        settlementStatus: shifts.settlementStatus,
        openingCash: shifts.openingCash,
        actualSettlement: shifts.actualSettlement,
        settledAt: shifts.settledAt,
        settledById: shifts.settledById,
        settlementReceivedDate: shifts.settlementReceivedDate,
        settlementNote: shifts.settlementNote,
        settlementReopenCount: shifts.settlementReopenCount,
      })
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.status !== "CLOSED") {
      throw new ServiceError(
        "Shift belum ditutup. Tutup shift terlebih dahulu.",
        409,
      );
    }
    if (shift.settlementStatus !== "VERIFIED") {
      throw new ServiceError(
        "Setoran ini belum diverifikasi, jadi belum bisa dibuka kembali.",
        409,
      );
    }

    const totals = await getShiftTotals(shiftId, tx);
    const finalObligation =
      calculateExpectedCash(
        shift.openingCash,
        totals.totalCashSales,
        totals.approvedExpenses,
      ) + totals.disputedQrisSales;

    const reopenedAt = new Date();
    const [updated] = await tx
      .update(shifts)
      .set({
        settlementStatus: "PENDING",
        settledById: null,
        settledAt: null,
        settlementReceivedDate: null,
        actualSettlement: null,
        settlementNote: null,
        settlementReopenedAt: reopenedAt,
        settlementReopenedById: adminId,
        settlementReopenReason: reason,
        settlementReopenCount: sql`${shifts.settlementReopenCount} + 1`,
      })
      .where(
        and(
          eq(shifts.id, shiftId),
          eq(shifts.settlementStatus, "VERIFIED"),
        ),
      )
      .returning({
        id: shifts.id,
        settlementReopenCount: shifts.settlementReopenCount,
      });

    if (!updated) {
      throw new ServiceError("Setoran ini baru saja dibuka kembali.", 409);
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SETTLEMENT_REOPEN,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason,
        before: {
          settlementStatus: shift.settlementStatus,
          actualSettlement: shift.actualSettlement,
          settledAt: shift.settledAt?.toISOString() ?? null,
          settledById: shift.settledById,
          settlementReceivedDate:
            shift.settlementReceivedDate?.toISOString() ?? null,
          settlementNote: shift.settlementNote,
          settlementReopenCount: shift.settlementReopenCount,
          finalObligation,
        },
        after: {
          settlementStatus: "PENDING",
          actualSettlement: null,
          settledAt: null,
          settledById: null,
          settlementReceivedDate: null,
          settlementNote: null,
          settlementReopenedAt: reopenedAt.toISOString(),
          settlementReopenedById: adminId,
          settlementReopenCount: updated.settlementReopenCount,
          finalObligation,
          reason,
        },
      },
      tx,
    );

    return {
      shiftId,
      settlementStatus: "PENDING" as const,
      finalObligation,
      reopenedAt: reopenedAt.toISOString(),
      reopenCount: updated.settlementReopenCount,
    };
  });
}
