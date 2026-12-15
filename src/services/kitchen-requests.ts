import { asc, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  kitchenRequestItems,
  kitchenRequests,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import type {
  kitchenRequestCreateSchema,
  kitchenRequestSendSchema,
} from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { ServiceError } from "./errors";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CreateInput = z.infer<typeof kitchenRequestCreateSchema>;
type SendInput = z.infer<typeof kitchenRequestSendSchema>;

const PG_INT_MAX = 2_147_483_647;

/** Kunci permintaan agar tidak diproses dua admin sekaligus. */
async function lockRequest(
  tx: Transaction,
  id: string,
  expected: "PENDING" | "SENT",
) {
  const [request] = await tx
    .select()
    .from(kitchenRequests)
    .where(eq(kitchenRequests.id, id))
    .for("update")
    .limit(1);
  if (!request) throw new ServiceError("Permintaan tidak ditemukan.", 404);
  if (request.status !== expected) {
    throw new ServiceError(
      expected === "PENDING"
        ? "Permintaan ini sudah diproses. Muat ulang halaman."
        : "Hanya kiriman yang sudah dikirim yang bisa dibatalkan.",
      409,
    );
  }
  return request;
}

/** Kunci barang dengan urutan id yang sama di semua alur agar tidak deadlock. */
async function lockMaterials(tx: Transaction, ids: string[]) {
  const rows = await tx
    .select({
      id: rawMaterials.id,
      name: rawMaterials.name,
      usageUnit: rawMaterials.usageUnit,
      usedIn: rawMaterials.usedIn,
      stockQty: rawMaterials.stockQty,
      kitchenStockQty: rawMaterials.kitchenStockQty,
      avgUnitCostCents: rawMaterials.avgUnitCostCents,
      isActive: rawMaterials.isActive,
      isComplete: rawMaterials.isComplete,
    })
    .from(rawMaterials)
    .where(inArray(rawMaterials.id, [...new Set(ids)].sort()))
    .orderBy(asc(rawMaterials.id))
    .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

function listItems(tx: Transaction, requestId: string) {
  return tx
    .select()
    .from(kitchenRequestItems)
    .where(eq(kitchenRequestItems.requestId, requestId))
    .orderBy(asc(kitchenRequestItems.rawMaterialId));
}

/**
 * Pindahkan stok antara gudang dan dapur beserta dua baris kartu stoknya.
 * `qty` positif berarti gudang → dapur, negatif berarti dikembalikan.
 */
async function moveStock(
  tx: Transaction,
  input: {
    material: {
      id: string;
      stockQty: number;
      kitchenStockQty: number;
      avgUnitCostCents: number;
    };
    qty: number;
    type: "TRANSFER" | "TRANSFER_VOID";
    requestId: string;
    note: string;
    actorId: string;
  },
) {
  const { material, qty } = input;
  const stockQty = material.stockQty - qty;
  const kitchenStockQty = material.kitchenStockQty + qty;

  await tx
    .update(rawMaterials)
    .set({ stockQty, kitchenStockQty, updatedAt: new Date() })
    .where(eq(rawMaterials.id, material.id));

  const shared = {
    rawMaterialId: material.id,
    type: input.type,
    unitCostCents: material.avgUnitCostCents,
    referenceType: "KITCHEN_REQUEST",
    referenceId: input.requestId,
    note: input.note,
    createdById: input.actorId,
  };
  await tx.insert(rawMaterialMovements).values([
    { ...shared, location: "WAREHOUSE", qtyDelta: -qty, balanceAfter: stockQty },
    {
      ...shared,
      location: "KITCHEN",
      qtyDelta: qty,
      balanceAfter: kitchenStockQty,
    },
  ]);
}

/** Dapur meminta barang; stok belum berubah sampai admin mengirim. */
export async function createKitchenRequest(
  input: CreateInput,
  actorId: string,
) {
  const ids = input.items.map((item) => item.rawMaterialId);
  if (new Set(ids).size !== ids.length) {
    throw new ServiceError(
      "Barang yang sama tidak boleh diminta dua kali dalam satu permintaan.",
      400,
    );
  }

  return db.transaction(async (tx) => {
    const byId = await lockMaterials(tx, ids);
    for (const id of ids) {
      const material = byId.get(id);
      if (!material || !material.isActive || !material.isComplete) {
        throw new ServiceError(
          "Sebagian barang tidak ditemukan, nonaktif, atau datanya belum lengkap.",
          400,
        );
      }
      if (material.usedIn === "OUTLET") {
        throw new ServiceError(
          `${material.name} hanya untuk gerobak dan tidak bisa diminta dapur.`,
          400,
        );
      }
    }

    const [request] = await tx
      .insert(kitchenRequests)
      .values({ note: input.note ?? null, requestedById: actorId })
      .returning();
    await tx.insert(kitchenRequestItems).values(
      input.items.map((item) => ({
        requestId: request.id,
        rawMaterialId: item.rawMaterialId,
        requestedQty: item.requestedQty,
      })),
    );
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.KITCHEN_REQUEST_CREATE,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_REQUEST,
        entityId: request.id,
        reason: "Dapur minta barang ke gudang",
        before: {},
        after: {
          status: request.status,
          note: request.note,
          items: input.items.map((item) => ({
            name: byId.get(item.rawMaterialId)!.name,
            requestedQty: item.requestedQty,
          })),
        },
      },
      tx,
    );
    return request;
  });
}

/** Admin mengirim barang: stok gudang turun dan stok dapur naik. */
export async function sendKitchenRequest(
  id: string,
  input: SendInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, id, "PENDING");
    const items = await listItems(tx, id);

    const sentById = new Map(
      input.items.map((item) => [item.rawMaterialId, item.sentQty]),
    );
    if (
      input.items.length !== items.length ||
      items.some((item) => !sentById.has(item.rawMaterialId))
    ) {
      throw new ServiceError(
        "Daftar barang tidak sama dengan permintaan. Muat ulang halaman.",
        409,
      );
    }
    if (!input.items.some((item) => item.sentQty > 0)) {
      throw new ServiceError(
        "Semua jumlahnya 0. Tolak permintaan bila tidak ada yang dikirim.",
        400,
      );
    }

    const byId = await lockMaterials(
      tx,
      items.map((item) => item.rawMaterialId),
    );
    const sentItems: { name: string; requestedQty: number; sentQty: number }[] =
      [];
    for (const item of items) {
      const material = byId.get(item.rawMaterialId)!;
      const sentQty = sentById.get(item.rawMaterialId)!;
      if (sentQty > material.stockQty) {
        throw new ServiceError(
          `Stok gudang ${material.name} tidak cukup. Tersedia ${material.stockQty} ${material.usageUnit}, akan dikirim ${sentQty} ${material.usageUnit}.`,
          409,
        );
      }
      if (material.kitchenStockQty + sentQty > PG_INT_MAX) {
        throw new ServiceError(
          `Stok dapur ${material.name} akan melebihi batas sistem.`,
          400,
        );
      }
      await tx
        .update(kitchenRequestItems)
        .set({ sentQty })
        .where(eq(kitchenRequestItems.id, item.id));
      if (sentQty > 0) {
        await moveStock(tx, {
          material,
          qty: sentQty,
          type: "TRANSFER",
          requestId: id,
          note: "Kirim ke dapur",
          actorId,
        });
      }
      sentItems.push({
        name: material.name,
        requestedQty: item.requestedQty,
        sentQty,
      });
    }

    const [request] = await tx
      .update(kitchenRequests)
      .set({
        status: "SENT",
        handledById: actorId,
        handledAt: new Date(),
        handleNote: input.note ?? null,
      })
      .where(eq(kitchenRequests.id, id))
      .returning();
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.KITCHEN_REQUEST_SEND,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_REQUEST,
        entityId: id,
        reason: "Kirim barang gudang ke dapur",
        before: { status: "PENDING" },
        after: { status: "SENT", note: request.handleNote, items: sentItems },
      },
      tx,
    );
    return request;
  });
}

/** Tutup permintaan yang belum dikirim; stok tidak berubah. */
async function closePendingRequest(
  id: string,
  reason: string,
  actorId: string,
  status: "REJECTED" | "CANCELLED",
) {
  const handleNote = requireReversalReason(reason);
  return db.transaction(async (tx) => {
    await lockRequest(tx, id, "PENDING");
    const [request] = await tx
      .update(kitchenRequests)
      .set({ status, handledById: actorId, handledAt: new Date(), handleNote })
      .where(eq(kitchenRequests.id, id))
      .returning();
    await recordAudit(
      {
        actorId,
        action:
          status === "REJECTED"
            ? AUDIT_ACTIONS.KITCHEN_REQUEST_REJECT
            : AUDIT_ACTIONS.KITCHEN_REQUEST_CANCEL,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_REQUEST,
        entityId: id,
        reason: handleNote,
        before: { status: "PENDING" },
        after: { status },
      },
      tx,
    );
    return request;
  });
}

export function rejectKitchenRequest(
  id: string,
  reason: string,
  actorId: string,
) {
  return closePendingRequest(id, reason, actorId, "REJECTED");
}

export function cancelKitchenRequest(
  id: string,
  reason: string,
  actorId: string,
) {
  return closePendingRequest(id, reason, actorId, "CANCELLED");
}

/** Batalkan kiriman yang salah selama barangnya masih utuh di dapur. */
export async function voidKitchenRequest(
  id: string,
  reason: string,
  actorId: string,
) {
  const handleNote = requireReversalReason(reason);
  return db.transaction(async (tx) => {
    await lockRequest(tx, id, "SENT");
    const items = (await listItems(tx, id)).filter(
      (item) => (item.sentQty ?? 0) > 0,
    );
    const byId = await lockMaterials(
      tx,
      items.map((item) => item.rawMaterialId),
    );
    for (const item of items) {
      const material = byId.get(item.rawMaterialId)!;
      const qty = item.sentQty!;
      if (material.kitchenStockQty < qty) {
        throw new ServiceError(
          `Stok dapur ${material.name} tinggal ${material.kitchenStockQty} ${material.usageUnit}, jadi kiriman ini tidak bisa dibatalkan.`,
          409,
        );
      }
      await moveStock(tx, {
        material,
        qty: -qty,
        type: "TRANSFER_VOID",
        requestId: id,
        note: handleNote,
        actorId,
      });
    }
    const [request] = await tx
      .update(kitchenRequests)
      .set({
        status: "VOID",
        handledById: actorId,
        handledAt: new Date(),
        handleNote,
      })
      .where(eq(kitchenRequests.id, id))
      .returning();
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.KITCHEN_REQUEST_VOID,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_REQUEST,
        entityId: id,
        reason: handleNote,
        before: { status: "SENT" },
        after: { status: "VOID" },
      },
      tx,
    );
    return request;
  });
}
