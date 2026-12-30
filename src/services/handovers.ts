import { and, asc, eq, isNull, notExists, or } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  stockAllocations,
  stockHandovers,
  users,
  type StockHandover,
  type StockHandoverItem,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { scheduleDateKey } from "@/lib/schedule";
import { activeHandover } from "@/queries/handovers";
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
import { followActualBranchTx } from "./schedules";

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

const CANCEL_REASON = "Serah terima dagangan dibatalkan";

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

/** Antrekan pencatatan satu cabang agar dua orang tidak lolos bersamaan. */
async function lockBranch(tx: Transaction, branchId: string) {
  await tx
    .select({ id: branches.id })
    .from(branches)
    .where(eq(branches.id, branchId))
    .for("no key update");
}

/** Paket hari ini dari cara lama (tanpa serah terima) tetap harus dipakai. */
async function assertNoLegacyPackage(
  tx: Transaction,
  branchId: string,
  recipientId: string,
) {
  const [ready] = await tx
    .select({ id: stockAllocations.id })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.branchId, branchId),
        eq(stockAllocations.allocationDate, jakartaDateKey()),
        eq(stockAllocations.type, "INITIAL"),
        eq(stockAllocations.status, "PENDING"),
        or(
          isNull(stockAllocations.staffId),
          eq(stockAllocations.staffId, recipientId),
        ),
        notExists(
          tx
            .select({ id: stockHandovers.id })
            .from(stockHandovers)
            .where(eq(stockHandovers.allocationId, stockAllocations.id)),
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
}

/**
 * Satu cabang dan satu penerima hanya boleh punya satu catatan yang belum
 * dipakai, supaya barang yang sama tidak memotong stok dua kali. Catatan lama
 * hanya diganti bila penulisnya memang memilih menggantinya (`replaceIds`):
 * catatan itu dibatalkan dan stoknya kembali sebelum yang baru ditulis.
 */
async function settleActiveHandovers(
  tx: Transaction,
  target: { branchId: string; recipientId?: string; exceptId?: string },
  replaceIds: readonly string[],
  actorId: string,
) {
  const rows = await tx
    .select({
      id: stockHandovers.id,
      recipientId: stockHandovers.recipientId,
      recipientName: users.name,
      branchName: branches.name,
    })
    .from(stockHandovers)
    .innerJoin(users, eq(users.id, stockHandovers.recipientId))
    .innerJoin(branches, eq(branches.id, stockHandovers.branchId))
    .where(
      and(
        activeHandover(),
        or(
          eq(stockHandovers.branchId, target.branchId),
          target.recipientId
            ? eq(stockHandovers.recipientId, target.recipientId)
            : undefined,
        ),
      ),
    )
    .orderBy(asc(stockHandovers.id));
  const active = rows.filter((row) => row.id !== target.exceptId);
  const kept = active.find((row) => !replaceIds.includes(row.id));
  if (kept) {
    throw new ServiceError(
      `Barang ${kept.branchName} sudah dicatat untuk ${kept.recipientName} dan belum dipakai. Pakai, ubah, atau batalkan catatan itu dulu.`,
      409,
    );
  }
  for (const row of active) {
    const current = await lockHandover(tx, row.id);
    await cancelTx(tx, current, actorId, "Diganti catatan serah terima baru");
  }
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
      await lockBranch(tx, input.branchId);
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

      await assertNoLegacyPackage(tx, input.branchId, recipientId);
      await settleActiveHandovers(
        tx,
        { branchId: input.branchId, recipientId },
        input.replaceIds ?? [],
        actor.id,
      );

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
      const move = await followActualBranchTx(
        tx,
        {
          staffId: recipientId,
          branchId: handover.branchId,
          dateKey: scheduleDateKey(),
          reason: input.moveReason,
        },
        actor.id,
      );
      return { ...handover, move };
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
    await lockBranch(tx, input.branchId);
    const current = await lockHandover(tx, id);
    assertInvolved(current, actor);
    if (current.status !== "PENDING" || current.allocationId) {
      throw new ServiceError(PROCESSED, 409);
    }
    if (current.version !== input.version) throw new ServiceError(CHANGED, 409);
    if (current.branchId !== input.branchId) {
      await settleActiveHandovers(
        tx,
        { branchId: input.branchId, exceptId: id },
        [],
        actor.id,
      );
    }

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
    const move =
      current.branchId === handover.branchId
        ? null
        : await followActualBranchTx(
            tx,
            {
              staffId: current.recipientId,
              branchId: handover.branchId,
              dateKey: scheduleDateKey(),
              reason: input.moveReason,
            },
            actor.id,
          );
    return { ...handover, move };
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

async function markCancelled(
  tx: Transaction,
  current: StockHandover,
  actorId: string,
  reason: string,
) {
  const cancelledAt = new Date();
  await tx
    .update(stockHandovers)
    .set({
      status: "CANCELLED",
      cancelledById: actorId,
      cancelledAt,
      updatedAt: cancelledAt,
    })
    .where(eq(stockHandovers.id, current.id));
  await audit(
    tx,
    actorId,
    AUDIT_ACTIONS.HANDOVER_CANCEL,
    current.id,
    reason,
    { status: current.status, items: current.items },
    { status: "CANCELLED" },
  );
}

/** Batalkan catatan terkunci yang belum dipakai; stok yang terpotong kembali. */
async function cancelTx(
  tx: Transaction,
  current: StockHandover,
  actorId: string,
  reason: string,
) {
  const packaged = current.status === "CONFIRMED";
  if (
    current.status === "CANCELLED" ||
    packaged !== (current.allocationId !== null)
  ) {
    throw new ServiceError(PROCESSED, 409);
  }
  if (current.allocationId) {
    await cancelStockAllocationTx(tx, current.allocationId, actorId, { reason });
  }
  await markCancelled(tx, current, actorId, reason);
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
    }
    await cancelTx(tx, current, actor.id, CANCEL_REASON);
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

/** Tutup catatan milik shift yang dibatalkan; paketnya sudah dibatalkan. */
export async function cancelShiftHandoversTx(
  tx: Transaction,
  shiftId: string,
  actorId: string,
  reason: string,
) {
  const rows = await tx
    .select({ id: stockHandovers.id })
    .from(stockHandovers)
    .innerJoin(
      stockAllocations,
      eq(stockAllocations.id, stockHandovers.allocationId),
    )
    .where(eq(stockAllocations.shiftId, shiftId));
  for (const { id } of rows) {
    const current = await lockHandover(tx, id);
    if (current.status === "CANCELLED") continue;
    await markCancelled(tx, current, actorId, reason);
  }
}
