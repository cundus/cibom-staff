import { and, asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  doughMaterials,
  kitchenRequestItems,
  kitchenRequests,
  rawMaterialMovements,
  rawMaterials,
} from "@/db/schema";
import type { kitchenUsageSchema } from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { ServiceError } from "./errors";
import { lockWarehouseMaterials } from "./warehouse-stock";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type UsageInput = z.infer<typeof kitchenUsageSchema>;

/** Ubah stok gudang dan tulis satu baris kartu stok. */
async function moveStock(
  tx: Transaction,
  input: {
    material: { id: string; stockQty: number };
    qtyDelta: number;
    unitCostCents: number;
    type: "TRANSFER" | "TRANSFER_VOID";
    usageId: string;
    note: string;
    actorId: string;
  },
) {
  const balanceAfter = input.material.stockQty + input.qtyDelta;
  await tx
    .update(rawMaterials)
    .set({ stockQty: balanceAfter, updatedAt: new Date() })
    .where(eq(rawMaterials.id, input.material.id));
  await tx.insert(rawMaterialMovements).values({
    rawMaterialId: input.material.id,
    type: input.type,
    location: "WAREHOUSE",
    qtyDelta: input.qtyDelta,
    balanceAfter,
    unitCostCents: input.unitCostCents,
    referenceType: "KITCHEN_REQUEST",
    referenceId: input.usageId,
    note: input.note,
    createdById: input.actorId,
  });
}

/**
 * Catat barang gudang yang dipakai dapur di luar adonan (gas, minyak,
 * plastik). Stok langsung berkurang, boleh minus, dan nilainya menjadi biaya.
 * Bahan adonan ditolak karena stok dan biayanya sudah lewat Catat produksi.
 */
export async function recordKitchenUsage(input: UsageInput, actorId: string) {
  const ids = input.items.map((item) => item.rawMaterialId);
  if (new Set(ids).size !== ids.length) {
    throw new ServiceError("Barang yang sama tidak boleh dipilih dua kali.", 400);
  }

  return db.transaction(async (tx) => {
    const byId = await lockWarehouseMaterials(tx, ids);
    const inDough = new Set(
      (
        await tx
          .selectDistinct({ id: doughMaterials.rawMaterialId })
          .from(doughMaterials)
      ).map((row) => row.id),
    );
    for (const id of ids) {
      const material = byId.get(id);
      if (!material || !material.isActive || !material.isComplete) {
        throw new ServiceError(
          "Sebagian barang tidak ditemukan, nonaktif, atau datanya belum lengkap.",
          400,
        );
      }
      if (material.usedIn === "OUTLET") {
        throw new ServiceError(`${material.name} hanya untuk gerobak.`, 400);
      }
      if (material.category === "MAIN" || inDough.has(id)) {
        throw new ServiceError(
          `${material.name} adalah bahan produksi. Catat lewat Catat produksi supaya masuk HPP dan tidak terpotong dua kali.`,
          400,
        );
      }
    }

    const now = new Date();
    const [usage] = await tx
      .insert(kitchenRequests)
      .values({
        status: "SENT",
        note: input.note ?? null,
        requestedById: actorId,
        handledById: actorId,
        handledAt: now,
      })
      .returning();
    await tx.insert(kitchenRequestItems).values(
      input.items.map((item) => ({
        requestId: usage.id,
        rawMaterialId: item.rawMaterialId,
        requestedQty: item.qty,
        sentQty: item.qty,
      })),
    );
    for (const item of input.items) {
      const material = byId.get(item.rawMaterialId)!;
      await moveStock(tx, {
        material,
        qtyDelta: -item.qty,
        unitCostCents: material.avgUnitCostCents,
        type: "TRANSFER",
        usageId: usage.id,
        note: input.note ?? "Dipakai dapur",
        actorId,
      });
    }
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.KITCHEN_REQUEST_SEND,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_REQUEST,
        entityId: usage.id,
        reason: "Barang gudang dipakai dapur",
        before: {},
        after: {
          status: usage.status,
          note: usage.note,
          items: input.items.map((item) => ({
            name: byId.get(item.rawMaterialId)!.name,
            qty: item.qty,
          })),
        },
      },
      tx,
    );
    return usage;
  });
}

/** Batalkan catatan yang salah: stok kembali dan biayanya terhapus. */
export async function voidKitchenUsage(
  id: string,
  reason: string,
  actorId: string,
) {
  const handleNote = requireReversalReason(reason);
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(kitchenRequests)
      .where(eq(kitchenRequests.id, id))
      .for("update")
      .limit(1);
    if (!existing) throw new ServiceError("Catatan tidak ditemukan.", 404);
    if (existing.status !== "SENT") {
      throw new ServiceError("Catatan ini sudah dibatalkan.", 409);
    }

    // Harga saat dicatat, supaya biaya yang dibatalkan persis sama.
    const used = await tx
      .select({
        rawMaterialId: rawMaterialMovements.rawMaterialId,
        qtyDelta: rawMaterialMovements.qtyDelta,
        unitCostCents: rawMaterialMovements.unitCostCents,
      })
      .from(rawMaterialMovements)
      .where(
        and(
          eq(rawMaterialMovements.referenceType, "KITCHEN_REQUEST"),
          eq(rawMaterialMovements.referenceId, id),
          eq(rawMaterialMovements.type, "TRANSFER"),
        ),
      )
      .orderBy(asc(rawMaterialMovements.rawMaterialId));
    const byId = await lockWarehouseMaterials(
      tx,
      used.map((row) => row.rawMaterialId),
    );
    for (const row of used) {
      await moveStock(tx, {
        material: byId.get(row.rawMaterialId)!,
        qtyDelta: -row.qtyDelta,
        unitCostCents: row.unitCostCents,
        type: "TRANSFER_VOID",
        usageId: id,
        note: handleNote,
        actorId,
      });
    }
    const [usage] = await tx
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
    return usage;
  });
}
