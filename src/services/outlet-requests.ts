import {
  and,
  asc,
  eq,
  gt,
  inArray,
  isNotNull,
  notExists,
  or,
} from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  outletRequestItems,
  outletRequests,
  products,
  rawMaterialMovements,
  rawMaterials,
  shifts,
  stockAllocations,
} from "@/db/schema";
import { isProductAllowedForBusinessUnit } from "@/lib/business-units";
import { jakartaDateKey } from "@/lib/format";
import { addDays } from "@/lib/report-filters";
import type {
  outletDeliveryReceiveSchema,
  outletRequestInputSchema,
  outletRequestResolveSchema,
  outletRequestSendSchema,
} from "@/lib/validation";
import { shiftHasActiveMember } from "@/queries/shared";
import { cancelStockAllocationTx, createStockAllocationTx } from "./allocations";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
  type AuditAction,
} from "./audit";
import { assertStoredProductsAllowedForBusinessUnit } from "./business-unit-products";
import { ServiceError } from "./errors";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type RequestInput = z.infer<typeof outletRequestInputSchema>;
type SendInput = z.infer<typeof outletRequestSendSchema>;
type ReceiveInput = z.infer<typeof outletDeliveryReceiveSchema>;
type ResolveInput = z.infer<typeof outletRequestResolveSchema>;
type OutletRequestStatus = (typeof outletRequests.status.enumValues)[number];

const STALE = "Permintaan ini sudah diproses. Muat ulang halaman.";
/** Tutup shift lewat tengah malam masih dihitung sebagai hari jualan kemarin. */
const DAY_ROLLOVER_MS = 4 * 60 * 60 * 1000;

async function lockRequest(
  tx: Transaction,
  id: string,
  expected: OutletRequestStatus,
) {
  const [request] = await tx
    .select()
    .from(outletRequests)
    .where(eq(outletRequests.id, id))
    .for("update")
    .limit(1);
  if (!request) throw new ServiceError("Permintaan tidak ditemukan.", 404);
  if (request.status !== expected) throw new ServiceError(STALE, 409);
  return request;
}

function listItems(tx: Transaction, requestId: string) {
  return tx
    .select({
      id: outletRequestItems.id,
      productId: outletRequestItems.productId,
      rawMaterialId: outletRequestItems.rawMaterialId,
      productName: products.name,
      requestedQty: outletRequestItems.requestedQty,
      sentQty: outletRequestItems.sentQty,
      receivedQty: outletRequestItems.receivedQty,
      unitCostCents: outletRequestItems.unitCostCents,
    })
    .from(outletRequestItems)
    .leftJoin(products, eq(products.id, outletRequestItems.productId))
    .where(eq(outletRequestItems.requestId, requestId))
    .orderBy(asc(outletRequestItems.id));
}

/** Kunci barang dengan urutan id yang sama di semua alur agar tidak deadlock. */
async function lockMaterials(tx: Transaction, ids: string[]) {
  const rows =
    ids.length === 0
      ? []
      : await tx
          .select({
            id: rawMaterials.id,
            name: rawMaterials.name,
            category: rawMaterials.category,
            purchaseUnit: rawMaterials.purchaseUnit,
            usageUnit: rawMaterials.usageUnit,
            conversionFactor: rawMaterials.conversionFactor,
            stockQty: rawMaterials.stockQty,
            avgUnitCostCents: rawMaterials.avgUnitCostCents,
          })
          .from(rawMaterials)
          .where(inArray(rawMaterials.id, ids))
          .orderBy(asc(rawMaterials.id))
          .for("update");
  return new Map(rows.map((row) => [row.id, row]));
}

type LockedMaterial = NonNullable<
  ReturnType<Awaited<ReturnType<typeof lockMaterials>>["get"]>
>;

/**
 * Ubah stok gudang beserta kartu stoknya; `qtyDelta` negatif berarti keluar.
 * Saldo boleh minus bila barangnya ada tetapi belum dicatat.
 */
async function moveWarehouseStock(
  tx: Transaction,
  input: {
    material: LockedMaterial;
    qtyDelta: number;
    unitCostCents: number;
    requestId: string;
    note: string;
    actorId: string;
  },
) {
  const { material, qtyDelta } = input;
  if (qtyDelta === 0) return;
  const balanceAfter = material.stockQty + qtyDelta;
  await tx
    .update(rawMaterials)
    .set({ stockQty: balanceAfter, updatedAt: new Date() })
    .where(eq(rawMaterials.id, material.id));
  await tx.insert(rawMaterialMovements).values({
    rawMaterialId: material.id,
    type: qtyDelta < 0 ? "OUTLET_SEND" : "OUTLET_VOID",
    location: "WAREHOUSE",
    qtyDelta,
    balanceAfter,
    unitCostCents: input.unitCostCents,
    referenceType: "OUTLET_REQUEST",
    referenceId: input.requestId,
    note: input.note,
    createdById: input.actorId,
  });
}

function audit(
  tx: Transaction,
  input: {
    actorId: string;
    action: AuditAction;
    requestId: string;
    reason: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  },
) {
  const { requestId, ...rest } = input;
  return recordAudit(
    {
      ...rest,
      entityType: AUDIT_ENTITY_TYPES.OUTLET_REQUEST,
      entityId: requestId,
    },
    tx,
  );
}

/** Simpan permintaan satu cabang; daftar kosong berarti tidak butuh barang. */
async function insertRequest(
  tx: Transaction,
  input: RequestInput & {
    branchId: string;
    shiftId: string | null;
    neededDate: string;
  },
  actorId: string,
) {
  const productIds = input.products.map((item) => item.productId);
  const materialIds = input.materials.map((item) => item.rawMaterialId);
  if (
    new Set(productIds).size !== productIds.length ||
    new Set(materialIds).size !== materialIds.length
  ) {
    throw new ServiceError("Barang yang sama tidak boleh diminta dua kali.", 400);
  }

  const [branch] = await tx
    .select({
      name: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(branches)
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(eq(branches.id, input.branchId))
    .limit(1);
  if (!branch) throw new ServiceError("Cabang tidak ditemukan.", 400);

  const productRows =
    productIds.length === 0
      ? []
      : await tx
          .select({ id: products.id, name: products.name })
          .from(products)
          .where(
            and(inArray(products.id, productIds), eq(products.isActive, true)),
          );
  if (productRows.length !== productIds.length) {
    throw new ServiceError(
      "Sebagian dagangan tidak tersedia lagi. Muat ulang halaman.",
      400,
    );
  }
  await assertStoredProductsAllowedForBusinessUnit(
    tx,
    input.products,
    branch.businessUnitId,
    branch.businessUnitName,
  );

  const materialRows =
    materialIds.length === 0
      ? []
      : await tx
          .select({
            id: rawMaterials.id,
            name: rawMaterials.name,
            usedIn: rawMaterials.usedIn,
            businessUnitId: rawMaterials.businessUnitId,
          })
          .from(rawMaterials)
          .where(
            and(
              inArray(rawMaterials.id, materialIds),
              eq(rawMaterials.isActive, true),
              eq(rawMaterials.isComplete, true),
            ),
          );
  if (materialRows.length !== materialIds.length) {
    throw new ServiceError(
      "Sebagian barang tidak ditemukan, nonaktif, atau datanya belum lengkap.",
      400,
    );
  }
  for (const material of materialRows) {
    if (
      material.usedIn === "KITCHEN" ||
      !isProductAllowedForBusinessUnit(
        material.businessUnitId,
        branch.businessUnitId,
      )
    ) {
      throw new ServiceError(
        `${material.name} bukan barang untuk gerobak ini.`,
        400,
      );
    }
  }

  const isEmpty = productIds.length + materialIds.length === 0;
  const [request] = await tx
    .insert(outletRequests)
    .values({
      branchId: input.branchId,
      shiftId: input.shiftId,
      neededDate: input.neededDate,
      status: isEmpty ? "NOT_NEEDED" : "PENDING",
      note: input.note ?? null,
      requestedById: actorId,
    })
    .returning();
  if (!isEmpty) {
    await tx.insert(outletRequestItems).values([
      ...input.products.map((item) => ({
        requestId: request.id,
        productId: item.productId,
        requestedQty: item.requestedQty,
      })),
      ...input.materials.map((item) => ({
        requestId: request.id,
        rawMaterialId: item.rawMaterialId,
        requestedQty: item.requestedQty,
      })),
    ]);
  }

  const nameById = new Map(
    [...productRows, ...materialRows].map((row) => [row.id, row.name]),
  );
  await audit(tx, {
    actorId,
    action: AUDIT_ACTIONS.OUTLET_REQUEST_CREATE,
    requestId: request.id,
    reason: isEmpty
      ? "Gerobak tidak butuh barang"
      : "Gerobak minta barang ke gudang",
    before: {},
    after: {
      status: request.status,
      branchName: branch.name,
      neededDate: request.neededDate,
      note: request.note,
      items: [
        ...input.products.map((item) => ({
          name: nameById.get(item.productId),
          requestedQty: item.requestedQty,
        })),
        ...input.materials.map((item) => ({
          name: nameById.get(item.rawMaterialId),
          requestedQty: item.requestedQty,
        })),
      ],
    },
  });
  return request;
}

/**
 * Admin membuat permintaan sendiri, mis. cabang baru atau shift ditutup paksa.
 * Default untuk jualan besok, sama seperti permintaan dari tutup shift.
 */
export async function createOutletRequest(
  input: RequestInput & { branchId: string },
  actorId: string,
) {
  if (input.products.length + input.materials.length === 0) {
    throw new ServiceError("Isi jumlah minimal satu barang.", 400);
  }
  const neededDate = addDays(jakartaDateKey(), 1);
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: outletRequests.id, status: outletRequests.status })
      .from(outletRequests)
      .where(
        and(
          eq(outletRequests.branchId, input.branchId),
          eq(outletRequests.neededDate, neededDate),
          inArray(outletRequests.status, ["PENDING", "SENT", "DISCREPANCY"]),
        ),
      )
      .limit(1);
    if (existing) {
      throw new ServiceError(
        "Cabang ini sudah punya permintaan aktif untuk tanggal tersebut. Selesaikan atau batalkan dulu permintaan lama.",
        409,
      );
    }
    return insertRequest(
      tx,
      { ...input, shiftId: null, neededDate },
      actorId,
    );
  });
}

/**
 * Catat permintaan saat tutup shift. Bila shift pernah dibuka kembali,
 * permintaan lama yang belum dikirim diganti; yang sudah dikirim dibiarkan.
 */
export async function recordShiftOutletRequest(
  tx: Transaction,
  shift: { id: string; branchId: string },
  input: RequestInput,
  actorId: string,
) {
  const salesDay = jakartaDateKey(new Date(Date.now() - DAY_ROLLOVER_MS));
  const neededDate = addDays(salesDay, 1);
  const previous = await tx
    .select({ id: outletRequests.id, status: outletRequests.status })
    .from(outletRequests)
    .where(
      and(
        inArray(outletRequests.status, ["NOT_NEEDED", "PENDING"]),
        or(
          eq(outletRequests.shiftId, shift.id),
          and(
            eq(outletRequests.branchId, shift.branchId),
            eq(outletRequests.neededDate, neededDate),
          ),
        ),
      ),
    )
    .for("update");
  for (const request of previous) {
    const handleNote = "Diganti permintaan baru saat shift ditutup ulang.";
    await tx
      .update(outletRequests)
      .set({
        status: "CANCELLED",
        handledById: actorId,
        handledAt: new Date(),
        handleNote,
      })
      .where(eq(outletRequests.id, request.id));
    await audit(tx, {
      actorId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_CANCEL,
      requestId: request.id,
      reason: handleNote,
      before: { status: request.status },
      after: { status: "CANCELLED" },
    });
  }

  return insertRequest(
    tx,
    {
      ...input,
      branchId: shift.branchId,
      shiftId: shift.id,
      neededDate,
    },
    actorId,
  );
}

/**
 * Admin mengirim barang. Dagangan menjadi paket alokasi buka shift untuk cabang
 * ini; barang pendukung langsung keluar dari stok gudang.
 */
export async function sendOutletRequest(
  id: string,
  input: SendInput,
  actorId: string,
) {
  if (input.allocationDate < jakartaDateKey()) {
    throw new ServiceError("Tanggal kirim tidak boleh sudah lewat.", 400);
  }
  return db.transaction(async (tx) => {
    const request = await lockRequest(tx, id, "PENDING");
    const items = await listItems(tx, id);
    const sentById = new Map(
      input.items.map((item) => [item.itemId, item.sentQty]),
    );
    if (
      input.items.length !== items.length ||
      items.some((item) => !sentById.has(item.id))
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

    const productItems = items.flatMap((item) => {
      const allocatedQty = sentById.get(item.id)!;
      return item.productId && allocatedQty > 0
        ? [{ productId: item.productId, allocatedQty }]
        : [];
    });
    if (productItems.length > 0) {
      const [existingPackage] = await tx
        .select({ id: stockAllocations.id })
        .from(stockAllocations)
        .where(
          and(
            eq(stockAllocations.branchId, request.branchId),
            eq(stockAllocations.allocationDate, input.allocationDate),
            eq(stockAllocations.type, "INITIAL"),
            eq(stockAllocations.status, "PENDING"),
          ),
        )
        .limit(1);
      if (existingPackage) {
        throw new ServiceError(
          "Cabang ini sudah punya paket dagangan untuk tanggal tersebut. Batalkan paket lama atau isi 0 pada dagangan.",
          409,
        );
      }
    }
    const allocation =
      productItems.length > 0
        ? await createStockAllocationTx(
            tx,
            {
              allocationDate: input.allocationDate,
              branchId: request.branchId,
              note: input.note,
              items: productItems,
            },
            actorId,
          )
        : null;

    const materials = await lockMaterials(
      tx,
      items.flatMap((item) => item.rawMaterialId ?? []),
    );
    const sentItems: Record<string, unknown>[] = [];
    for (const item of items) {
      const sentQty = sentById.get(item.id)!;
      const material = item.rawMaterialId
        ? materials.get(item.rawMaterialId)!
        : null;
      const unitCostCents = material?.avgUnitCostCents ?? 0;
      await tx
        .update(outletRequestItems)
        .set({ sentQty, unitCostCents })
        .where(eq(outletRequestItems.id, item.id));
      if (material) {
        await moveWarehouseStock(tx, {
          material,
          qtyDelta: -sentQty,
          unitCostCents,
          requestId: id,
          note: "Kirim ke gerobak",
          actorId,
        });
      }
      sentItems.push({
        name: material?.name ?? item.productName,
        requestedQty: item.requestedQty,
        sentQty,
      });
    }

    const [updated] = await tx
      .update(outletRequests)
      .set({
        status: "SENT",
        neededDate: input.allocationDate,
        allocationId: allocation?.id ?? null,
        handledById: actorId,
        handledAt: new Date(),
        handleNote: input.note ?? null,
      })
      .where(eq(outletRequests.id, id))
      .returning();
    await audit(tx, {
      actorId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_SEND,
      requestId: id,
      reason: "Kirim barang gudang ke gerobak",
      before: { status: "PENDING" },
      after: {
        status: "SENT",
        neededDate: updated.neededDate,
        note: updated.handleNote,
        items: sentItems,
      },
    });
    return updated;
  });
}

/** Tolak permintaan yang belum dikirim; stok tidak berubah. */
export async function rejectOutletRequest(
  id: string,
  reason: string,
  actorId: string,
) {
  const handleNote = requireReversalReason(reason);
  return db.transaction(async (tx) => {
    await lockRequest(tx, id, "PENDING");
    const [request] = await tx
      .update(outletRequests)
      .set({
        status: "REJECTED",
        handledById: actorId,
        handledAt: new Date(),
        handleNote,
      })
      .where(eq(outletRequests.id, id))
      .returning();
    await audit(tx, {
      actorId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_REJECT,
      requestId: id,
      reason: handleNote,
      before: { status: "PENDING" },
      after: { status: "REJECTED" },
    });
    return request;
  });
}

/** Batalkan kiriman yang belum diterima gerobak; semua stok dikembalikan. */
export async function voidOutletRequest(
  id: string,
  reason: string,
  actorId: string,
) {
  const handleNote = requireReversalReason(reason);
  return db.transaction(async (tx) => {
    // Alokasi dikunci lebih dulu, sama seperti urutan saat staff buka shift.
    const [linked] = await tx
      .select({ allocationId: outletRequests.allocationId })
      .from(outletRequests)
      .where(eq(outletRequests.id, id))
      .limit(1);
    const [allocation] = linked?.allocationId
      ? await tx
          .select({ id: stockAllocations.id, status: stockAllocations.status })
          .from(stockAllocations)
          .where(eq(stockAllocations.id, linked.allocationId))
          .for("update")
      : [];
    await lockRequest(tx, id, "SENT");
    if (allocation?.status === "PENDING") {
      await cancelStockAllocationTx(tx, allocation.id, actorId, {
        reason: handleNote,
      });
    } else if (allocation && allocation.status !== "CANCELLED") {
      throw new ServiceError(
        "Dagangan kiriman ini sudah dipakai buka shift, jadi tidak bisa dibatalkan. Barang pendukung yang tidak sampai bisa dilaporkan staff sebagai selisih.",
        409,
      );
    }

    const items = (await listItems(tx, id)).filter(
      (item) => item.rawMaterialId && (item.sentQty ?? 0) > 0,
    );
    const materials = await lockMaterials(
      tx,
      items.map((item) => item.rawMaterialId!),
    );
    for (const item of items) {
      await moveWarehouseStock(tx, {
        material: materials.get(item.rawMaterialId!)!,
        qtyDelta: item.sentQty!,
        unitCostCents: item.unitCostCents,
        requestId: id,
        note: handleNote,
        actorId,
      });
    }
    const [request] = await tx
      .update(outletRequests)
      .set({
        status: "VOID",
        handledById: actorId,
        handledAt: new Date(),
        handleNote,
      })
      .where(eq(outletRequests.id, id))
      .returning();
    await audit(tx, {
      actorId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_VOID,
      requestId: id,
      reason: handleNote,
      before: { status: "SENT" },
      after: { status: "VOID" },
    });
    return request;
  });
}

/** Staff mengecek barang pendukung yang sampai di cabangnya. */
export async function receiveOutletDeliveryTx(
  tx: Transaction,
  branchId: string,
  input: ReceiveInput,
  actorId: string,
) {
  const request = await lockRequest(tx, input.requestId, "SENT");
  if (request.branchId !== branchId) {
    throw new ServiceError("Kiriman ini untuk cabang lain.", 403);
  }
  const items = (await listItems(tx, request.id)).filter(
    (item) => item.rawMaterialId && (item.sentQty ?? 0) > 0,
  );
  const receivedById = new Map(
    input.items.map((item) => [item.itemId, item.receivedQty]),
  );
  if (
    input.items.length !== items.length ||
    items.some((item) => !receivedById.has(item.id))
  ) {
    throw new ServiceError(
      "Daftar barang tidak sama dengan kiriman. Muat ulang halaman.",
      409,
    );
  }

  const hasDiscrepancy = items.some(
    (item) => receivedById.get(item.id) !== item.sentQty,
  );
  for (const item of items) {
    const receivedQty = receivedById.get(item.id)!;
    await tx
      .update(outletRequestItems)
      .set({ receivedQty, finalQty: hasDiscrepancy ? null : receivedQty })
      .where(eq(outletRequestItems.id, item.id));
  }
  const status = hasDiscrepancy ? "DISCREPANCY" : "RECEIVED";
  const [updated] = await tx
    .update(outletRequests)
    .set({
      status,
      receivedById: actorId,
      receivedAt: new Date(),
      receiveNote: input.note ?? null,
    })
    .where(eq(outletRequests.id, request.id))
    .returning();
  await audit(tx, {
    actorId,
    action: AUDIT_ACTIONS.OUTLET_REQUEST_RECEIVE,
    requestId: request.id,
    reason: hasDiscrepancy
      ? "Barang yang diterima tidak sama dengan kiriman"
      : "Barang diterima sesuai kiriman",
    before: { status: "SENT" },
    after: {
      status,
      note: updated.receiveNote,
      items: items.map((item) => ({
        rawMaterialId: item.rawMaterialId,
        sentQty: item.sentQty,
        receivedQty: receivedById.get(item.id),
      })),
    },
  });
  return updated;
}

/** Terima kiriman yang datang setelah shift dibuka. */
export async function receiveOutletDelivery(
  input: ReceiveInput,
  staffId: string,
) {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select({ branchId: shifts.branchId })
      .from(shifts)
      .where(and(shiftHasActiveMember(staffId), eq(shifts.status, "OPEN")))
      .limit(1);
    if (!shift) {
      throw new ServiceError("Buka shift dulu sebelum menerima barang.", 409);
    }
    return receiveOutletDeliveryTx(tx, shift.branchId, input, staffId);
  });
}

/**
 * Kiriman yang hanya berisi dagangan selesai begitu paketnya dipakai buka
 * shift, karena tidak ada barang pendukung yang perlu dicek.
 */
export async function completeProductOnlyDelivery(
  tx: Transaction,
  allocationId: string,
  staffId: string,
) {
  const completed = await tx
    .select({ id: outletRequests.id })
    .from(outletRequests)
    .where(
      and(
        eq(outletRequests.allocationId, allocationId),
        eq(outletRequests.status, "SENT"),
        notExists(
          tx
            .select({ id: outletRequestItems.id })
            .from(outletRequestItems)
            .where(
              and(
                eq(outletRequestItems.requestId, outletRequests.id),
                isNotNull(outletRequestItems.rawMaterialId),
                gt(outletRequestItems.sentQty, 0),
              ),
            ),
        ),
      ),
    )
    .for("update");
  if (completed.length === 0) return;

  const receivedAt = new Date();
  await tx
    .update(outletRequests)
    .set({ status: "RECEIVED", receivedById: staffId, receivedAt })
    .where(
      inArray(
        outletRequests.id,
        completed.map((row) => row.id),
      ),
    );
  for (const request of completed) {
    await audit(tx, {
      actorId: staffId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_RECEIVE,
      requestId: request.id,
      reason: "Kiriman dagangan selesai saat paket dipakai buka shift",
      before: { status: "SENT" },
      after: { status: "RECEIVED" },
    });
  }
}

/**
 * Putuskan selisih terima. `FOLLOW_STAFF`: hitungan staff yang benar, stok
 * gudang dan biaya cabang disesuaikan. `KEEP_SENT`: barang memang sudah keluar
 * (mis. hilang di jalan), sehingga tetap menjadi biaya cabang.
 */
export async function resolveOutletDiscrepancy(
  id: string,
  input: ResolveInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    await lockRequest(tx, id, "DISCREPANCY");
    const items = (await listItems(tx, id)).filter(
      (item) => item.receivedQty !== null,
    );
    const followStaff = input.decision === "FOLLOW_STAFF";
    const resolveNote =
      input.note ??
      (followStaff ? "Mengikuti hitungan staff" : "Tetap memakai jumlah kirim");
    const materials = await lockMaterials(
      tx,
      items.map((item) => item.rawMaterialId!),
    );
    const resolved: Record<string, unknown>[] = [];
    for (const item of items) {
      const material = materials.get(item.rawMaterialId!)!;
      const finalQty = followStaff ? item.receivedQty! : item.sentQty!;
      await tx
        .update(outletRequestItems)
        .set({ finalQty })
        .where(eq(outletRequestItems.id, item.id));
      await moveWarehouseStock(tx, {
        material,
        qtyDelta: item.sentQty! - finalQty,
        unitCostCents: item.unitCostCents,
        requestId: id,
        note: resolveNote,
        actorId,
      });
      resolved.push({
        name: material.name,
        sentQty: item.sentQty,
        receivedQty: item.receivedQty,
        finalQty,
      });
    }
    const [request] = await tx
      .update(outletRequests)
      .set({
        status: "RECEIVED",
        resolvedById: actorId,
        resolvedAt: new Date(),
        resolveNote,
      })
      .where(eq(outletRequests.id, id))
      .returning();
    await audit(tx, {
      actorId,
      action: AUDIT_ACTIONS.OUTLET_REQUEST_RESOLVE,
      requestId: id,
      reason: resolveNote,
      before: { status: "DISCREPANCY" },
      after: { status: "RECEIVED", decision: input.decision, items: resolved },
    });
    return request;
  });
}
