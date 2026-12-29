import { and, eq, inArray, isNull, or } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  products,
  shiftStock,
  stockAllocations,
  stockHandovers,
  users,
  type StockHandover,
  type StockHandoverItem,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission, type Permission, type Role } from "@/lib/permissions";
import type {
  handoverCreateSchema,
  handoverReviseSchema,
} from "@/lib/validation";
import {
  assertAllocationTargets,
  cancelStockAllocationTx,
  createStockAllocationTx,
  loadProductSnapshots,
} from "./allocations";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  type AuditAction,
} from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CreateInput = z.infer<typeof handoverCreateSchema>;
type ReviseInput = z.infer<typeof handoverReviseSchema>;

export type HandoverActor = {
  id: string;
  role: Role;
  permissions: readonly Permission[];
};

const CHANGED = "Jumlahnya baru saja diubah. Periksa lagi angka terbarunya.";
const PROCESSED = "Serah terima ini sudah diproses. Muat ulang halaman.";

const can = (actor: HandoverActor, permission: Permission) =>
  hasPermission(actor.role, permission, actor.permissions);

async function lockHandover(tx: Transaction, id: string) {
  const [handover] = await tx
    .select()
    .from(stockHandovers)
    .where(eq(stockHandovers.id, id))
    .for("update")
    .limit(1);
  if (!handover) throw new ServiceError("Serah terima tidak ditemukan.", 404);
  return handover;
}

function assertInvolved(handover: StockHandover, actor: HandoverActor) {
  if (handover.recipientId !== actor.id && !can(actor, "handover:manage")) {
    throw new ServiceError("Serah terima ini milik staff lain.", 403);
  }
}

function audit(
  tx: Transaction,
  actorId: string,
  action: AuditAction,
  handoverId: string,
  reason: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  return recordAudit(
    {
      actorId,
      action,
      entityType: AUDIT_ENTITY_TYPES.STOCK_HANDOVER,
      entityId: handoverId,
      reason,
      before,
      after,
    },
    tx,
  );
}

/** Validasi cabang dan produk, lalu simpan nama produknya. */
async function readItems(
  tx: Transaction,
  branchId: string,
  items: { productId: string; qty: number }[],
): Promise<StockHandoverItem[]> {
  const target = await assertAllocationTargets(tx, branchId, null);
  const snapshots = await loadProductSnapshots(
    tx,
    items.map((item) => ({ productId: item.productId, allocatedQty: item.qty })),
    target,
  );
  return snapshots.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    qty: item.allocatedQty,
  }));
}

/**
 * Catat barang yang dibawa dari dapur. Stok dapur belum berubah sampai pihak
 * lain menyetujui. Staff hanya bisa mencatat untuk dirinya sendiri.
 */
export async function createHandover(input: CreateInput, actor: HandoverActor) {
  const recipientId = input.recipientId ?? actor.id;
  const byRecipient = recipientId === actor.id;
  if (!byRecipient && !can(actor, "handover:manage")) {
    throw new ServiceError("Kamu hanya bisa mencatat barang untuk dirimu.", 403);
  }
  if (byRecipient && !can(actor, "shift:operate")) {
    throw new ServiceError("Pilih staff yang membawa barang.", 400, {
      recipientId: "Pilih penerima",
    });
  }

  try {
    return await db.transaction(async (tx) => {
      if (!byRecipient) {
        const [recipient] = await tx
          .select({ role: users.role, isActive: users.isActive })
          .from(users)
          .where(eq(users.id, recipientId))
          .limit(1);
        if (!recipient?.isActive || recipient.role !== "STAFF_PENJUALAN") {
          throw new ServiceError("Penerima harus staff penjualan aktif.", 400, {
            recipientId: "Pilih penerima lain",
          });
        }
      }
      const items = await readItems(tx, input.branchId, input.items);
      const handoverDate = jakartaDateKey();

      // Paket yang masih bisa dipakai staff ini tidak boleh dicatat dua kali.
      const [ready] = await tx
        .select({ id: stockAllocations.id })
        .from(stockAllocations)
        .where(
          and(
            eq(stockAllocations.branchId, input.branchId),
            eq(stockAllocations.allocationDate, handoverDate),
            eq(stockAllocations.type, "INITIAL"),
            eq(stockAllocations.status, "PENDING"),
            or(
              isNull(stockAllocations.staffId),
              eq(stockAllocations.staffId, recipientId),
            ),
          ),
        )
        .limit(1);
      if (ready) {
        throw new ServiceError(
          "Cabang ini sudah punya paket dagangan yang siap dipakai hari ini. Pakai paket itu untuk membuka shift.",
          409,
        );
      }

      const [handover] = await tx
        .insert(stockHandovers)
        .values({
          handoverDate,
          branchId: input.branchId,
          recipientId,
          items,
          note: input.note ?? null,
          writtenById: actor.id,
          writtenByRecipient: byRecipient,
        })
        .returning();
      await audit(
        tx,
        actor.id,
        AUDIT_ACTIONS.HANDOVER_CREATE,
        handover.id,
        byRecipient
          ? "Staff mencatat barang dari dapur"
          : "Dapur mencatat barang untuk staff",
        {},
        { branchId: handover.branchId, recipientId, items, note: handover.note },
      );
      return handover;
    });
  } catch (error) {
    if (isUniqueViolation(error, "stock_handovers_one_waiting_per_recipient")) {
      throw new ServiceError(
        "Staff ini masih punya catatan serah terima yang belum disetujui. Ubah catatan itu saja.",
        409,
      );
    }
    throw error;
  }
}

/** Ubah jumlah sebelum disetujui; pengubahnya menjadi penulis baru. */
export async function reviseHandover(
  id: string,
  input: ReviseInput,
  actor: HandoverActor,
) {
  return db.transaction(async (tx) => {
    const current = await lockHandover(tx, id);
    assertInvolved(current, actor);
    if (current.status !== "PENDING" || current.allocationId) {
      throw new ServiceError(PROCESSED, 409);
    }
    if (current.version !== input.version) throw new ServiceError(CHANGED, 409);

    const items = await readItems(tx, input.branchId, input.items);
    const [handover] = await tx
      .update(stockHandovers)
      .set({
        branchId: input.branchId,
        items,
        note: input.note ?? null,
        version: current.version + 1,
        writtenById: actor.id,
        writtenByRecipient: current.recipientId === actor.id,
        updatedAt: new Date(),
      })
      .where(eq(stockHandovers.id, id))
      .returning();
    await audit(
      tx,
      actor.id,
      AUDIT_ACTIONS.HANDOVER_REVISE,
      id,
      "Mengubah jumlah serah terima",
      { branchId: current.branchId, items: current.items, note: current.note },
      { branchId: handover.branchId, items, note: handover.note },
    );
    return handover;
  });
}

/** Jadikan paket alokasi buka shift; di sinilah stok dapur berkurang. */
async function createPackage(
  tx: Transaction,
  handover: StockHandover,
  actorId: string,
  allowDuplicate = false,
) {
  const allocation = await createStockAllocationTx(
    tx,
    {
      allocationDate: handover.handoverDate,
      branchId: handover.branchId,
      staffId: handover.recipientId,
      note: handover.note,
      items: handover.items.map((item) => ({
        productId: item.productId,
        allocatedQty: item.qty,
      })),
    },
    actorId,
    { allowDuplicate },
  );
  return allocation.id;
}

/**
 * "Jumlah sesuai" dari pihak yang tidak menulis angkanya. Tulisan staff
 * disetujui dapur atau admin; tulisan dapur disetujui penerima, atau admin dari
 * jauh. Bila shift sudah terlanjur dibuka, ini hanya menghapus tanda di admin.
 */
export async function confirmHandover(
  id: string,
  version: number,
  actor: HandoverActor,
) {
  return db.transaction(async (tx) => {
    const current = await lockHandover(tx, id);
    assertInvolved(current, actor);
    if (current.status !== "PENDING") throw new ServiceError(PROCESSED, 409);
    if (current.version !== version) throw new ServiceError(CHANGED, 409);

    const isRecipient = current.recipientId === actor.id;
    const allowed = current.writtenByRecipient
      ? !isRecipient
      : isRecipient ||
        (current.writtenById !== actor.id && can(actor, "approvals:manage"));
    if (!allowed) {
      throw new ServiceError(
        "Jumlah harus disetujui pihak lain, bukan pihak yang menulisnya.",
        403,
      );
    }

    const allocationId =
      current.allocationId ?? (await createPackage(tx, current, actor.id));
    const confirmedAt = new Date();
    await tx
      .update(stockHandovers)
      .set({
        status: "CONFIRMED",
        allocationId,
        confirmedById: actor.id,
        confirmedAt,
        updatedAt: confirmedAt,
      })
      .where(eq(stockHandovers.id, id));
    await audit(
      tx,
      actor.id,
      AUDIT_ACTIONS.HANDOVER_CONFIRM,
      id,
      current.allocationId
        ? "Jumlah disetujui setelah shift dibuka"
        : "Jumlah sesuai",
      { status: current.status, disputeNote: current.disputeNote },
      { status: "CONFIRMED", allocationId, items: current.items },
    );
    return { id, allocationId, recipientId: current.recipientId };
  });
}

/** Dapur melaporkan jumlah beda setelah shift terlanjur dibuka. */
export async function disputeHandover(
  id: string,
  note: string,
  actor: HandoverActor,
) {
  return db.transaction(async (tx) => {
    const current = await lockHandover(tx, id);
    if (current.recipientId === actor.id || !can(actor, "handover:manage")) {
      throw new ServiceError("Hanya dapur yang bisa melaporkan ini.", 403);
    }
    if (current.status !== "PENDING") throw new ServiceError(PROCESSED, 409);
    if (!current.allocationId) {
      throw new ServiceError(
        "Shift belum dibuka, jadi jumlahnya masih bisa langsung diubah.",
        409,
      );
    }
    await tx
      .update(stockHandovers)
      .set({ disputeNote: note, updatedAt: new Date() })
      .where(eq(stockHandovers.id, id));
    await audit(
      tx,
      actor.id,
      AUDIT_ACTIONS.HANDOVER_DISPUTE,
      id,
      note,
      { disputeNote: current.disputeNote },
      { disputeNote: note },
    );
  });
}

/**
 * Batalkan serah terima yang belum dipakai buka shift. Yang sudah disetujui
 * hanya bisa dibatalkan dapur/admin, dan stoknya kembali ke dapur.
 */
export async function cancelHandover(id: string, actor: HandoverActor) {
  return db.transaction(async (tx) => {
    const current = await lockHandover(tx, id);
    assertInvolved(current, actor);
    if (
      current.status === "CANCELLED" ||
      (current.status === "PENDING" && current.allocationId)
    ) {
      throw new ServiceError(PROCESSED, 409);
    }
    if (current.status === "CONFIRMED") {
      if (!can(actor, "handover:manage")) {
        throw new ServiceError(
          "Jumlahnya sudah terkunci. Minta dapur atau admin membatalkannya.",
          403,
        );
      }
      if (!current.allocationId) throw new ServiceError(PROCESSED, 409);
      await cancelStockAllocationTx(tx, current.allocationId, actor.id, {
        reason: "Serah terima dagangan dibatalkan",
      });
    }
    const cancelledAt = new Date();
    await tx
      .update(stockHandovers)
      .set({
        status: "CANCELLED",
        cancelledById: actor.id,
        cancelledAt,
        updatedAt: cancelledAt,
      })
      .where(eq(stockHandovers.id, id));
    await audit(
      tx,
      actor.id,
      AUDIT_ACTIONS.HANDOVER_CANCEL,
      id,
      "Serah terima dagangan dibatalkan",
      { status: current.status, items: current.items },
      { status: "CANCELLED" },
    );
  });
}

/**
 * Dipakai buka shift bila dapur belum sempat menyetujui: stok dapur langsung
 * dipotong sesuai catatan staff, dan statusnya tetap `PENDING` sebagai tanda
 * untuk dapur dan admin.
 */
export async function releaseUnconfirmedHandoverTx(
  tx: Transaction,
  id: string,
  staffId: string,
) {
  const current = await lockHandover(tx, id);
  if (current.recipientId !== staffId) {
    throw new ServiceError("Serah terima ini milik staff lain.", 403);
  }
  if (current.status !== "PENDING" || current.allocationId) {
    // Mis. dapur baru saja menyetujui: layar staff perlu memuat paketnya.
    throw new ServiceError(PROCESSED, 409);
  }
  if (!current.writtenByRecipient) {
    throw new ServiceError(
      "Dapur baru mengubah jumlahnya. Periksa, lalu tekan Jumlah sesuai.",
      409,
    );
  }
  const allocationId = await createPackage(tx, current, staffId, true);
  await tx
    .update(stockHandovers)
    .set({ allocationId, updatedAt: new Date() })
    .where(eq(stockHandovers.id, id));
  await audit(
    tx,
    staffId,
    AUDIT_ACTIONS.HANDOVER_OPEN_UNCONFIRMED,
    id,
    "Shift dibuka sebelum dapur menyetujui jumlahnya",
    { status: current.status },
    { status: current.status, allocationId, items: current.items },
  );
  return allocationId;
}

/**
 * Barang yang dibawa staff tetapi tidak ada di paketnya. Langsung masuk stok
 * kasir dan memotong stok dapur; tercatat sebagai serah terima yang belum
 * dicek supaya dapur dan admin melihat tandanya.
 */
export async function addExtraItemsTx(
  tx: Transaction,
  shift: { id: string; branchId: string },
  staffId: string,
  items: { productId: string; qty: number }[],
) {
  const stock = await tx
    .select({
      productId: shiftStock.productId,
      productName: shiftStock.productName,
    })
    .from(shiftStock)
    .where(eq(shiftStock.shiftId, shift.id));
  const packaged = stock.find((row) =>
    items.some((item) => item.productId === row.productId),
  );
  if (packaged) {
    throw new ServiceError(
      `${packaged.productName} sudah ada di paket. Laporkan lewat selisih jumlah bila angkanya beda.`,
      409,
    );
  }

  const allocation = await createStockAllocationTx(
    tx,
    {
      allocationDate: jakartaDateKey(),
      branchId: shift.branchId,
      staffId,
      note: "Barang tambahan di luar paket, dicatat staff saat buka shift",
      items: items.map((item) => ({
        productId: item.productId,
        allocatedQty: item.qty,
      })),
    },
    staffId,
    { allowDuplicate: true, receivedForShiftId: shift.id },
  );
  const categories = await tx
    .select({ id: products.id, category: products.category })
    .from(products)
    .where(
      inArray(
        products.id,
        items.map((item) => item.productId),
      ),
    );
  await tx.insert(shiftStock).values(
    allocation.items.map((item, index) => ({
      shiftId: shift.id,
      productId: item.productId,
      productName: item.productName,
      category:
        categories.find((row) => row.id === item.productId)?.category ??
        "Lainnya",
      unitPrice: item.unitPrice,
      unitHpp: item.unitHpp,
      openingStock: 0,
      restockedQty: item.allocatedQty,
      sortOrder: stock.length + index,
    })),
  );

  const recorded = allocation.items.map((item) => ({
    productId: item.productId,
    productName: item.productName,
    qty: item.allocatedQty,
  }));
  const [handover] = await tx
    .insert(stockHandovers)
    .values({
      handoverDate: allocation.allocationDate,
      branchId: shift.branchId,
      recipientId: staffId,
      items: recorded,
      writtenById: staffId,
      writtenByRecipient: true,
      allocationId: allocation.id,
    })
    .returning({ id: stockHandovers.id });
  await audit(
    tx,
    staffId,
    AUDIT_ACTIONS.HANDOVER_OPEN_UNCONFIRMED,
    handover.id,
    "Staff menambah barang di luar paket saat buka shift",
    {},
    { status: "PENDING", allocationId: allocation.id, items: recorded },
  );
}
