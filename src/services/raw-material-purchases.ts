import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  auditLogs,
  businessUnits,
  financeEntries,
  rawMaterialMovements,
  rawMaterialPurchaseItems,
  rawMaterialPurchases,
  rawMaterials,
} from "@/db/schema";
import {
  computeMovingAverageCostCents,
  replayAverageCostCents,
  toUsageQty,
  type CostHistoryEvent,
} from "@/lib/inventory";
import { jakartaDateKey } from "@/lib/format";
import type {
  rawMaterialPurchaseSchema,
  rawMaterialPurchaseVoidSchema,
} from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { ServiceError } from "./errors";

type PurchaseInput = z.infer<typeof rawMaterialPurchaseSchema>;
type PurchaseVoidInput = z.infer<typeof rawMaterialPurchaseVoidSchema>;

/** Tanggal `YYYY-MM-DD` menjadi tengah hari WIB agar tanggal tidak bergeser. */
function purchaseDateFrom(key: string) {
  return new Date(`${key}T12:00:00+07:00`);
}

function purchaseSnapshot(
  row: {
    purchaseDate: Date;
    supplierName: string | null;
    businessUnitId: string | null;
    paymentMethod: string;
    totalAmount: number;
    receiptPhotoKey: string | null;
    financeEntryId: string | null;
    note: string | null;
    status: string;
    voidedAt: Date | null;
    voidReason: string | null;
  },
  items: {
    rawMaterialId: string;
    purchaseQty: number;
    usageQty: number;
    totalCost: number;
    unitCostCents: number;
    /** Harga rata-rata sebelum nota; dibaca lagi saat nota dibatalkan. */
    previousAvgUnitCostCents?: number;
    newAvgUnitCostCents?: number;
  }[],
) {
  return {
    purchaseDate: row.purchaseDate.toISOString(),
    supplierName: row.supplierName,
    businessUnitId: row.businessUnitId,
    paymentMethod: row.paymentMethod,
    totalAmount: row.totalAmount,
    receiptPhotoKey: row.receiptPhotoKey,
    financeEntryId: row.financeEntryId,
    note: row.note,
    status: row.status,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
    items,
  };
}

function financeSnapshot(row: {
  entryDate: Date;
  type: string;
  category: string;
  businessUnitId: string | null;
  paymentMethod: string;
  amount: number;
  description: string;
  note: string | null;
  status: string;
  voidedAt: Date | null;
  voidReason: string | null;
}) {
  return {
    entryDate: row.entryDate.toISOString(),
    type: row.type,
    category: row.category,
    branchId: null,
    businessUnitId: row.businessUnitId,
    paymentMethod: row.paymentMethod,
    amount: row.amount,
    description: row.description,
    note: row.note,
    status: row.status,
    voidedAt: row.voidedAt?.toISOString() ?? null,
    voidReason: row.voidReason,
  };
}

async function validateBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | null | undefined,
) {
  if (!businessUnitId) return null;
  const [unit] = await executor
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(eq(businessUnits.id, businessUnitId))
    .limit(1);
  if (!unit) {
    throw new ServiceError("Unit usaha tidak ditemukan.", 400, {
      businessUnitId: "Pilih unit usaha yang valid",
    });
  }
  return unit.id;
}

type CostedMaterial = {
  id: string;
  stockQty: number;
  kitchenStockQty: number;
  avgUnitCostCents: number;
};

/** Kelompokkan baris riwayat per bahan tanpa mengubah urutannya. */
function groupByMaterial<Row extends { materialId: string }>(rows: Row[]) {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row.materialId);
    if (group) group.push(row);
    else groups.set(row.materialId, [row]);
  }
  return groups;
}

/**
 * Harga rata-rata tiap bahan setelah sebuah nota dibatalkan. Riwayat semua
 * bahan dibaca sekaligus, jadi jumlah query tidak bertambah per bahan.
 */
async function averageCostsWithoutPurchase(
  tx: DbExecutor,
  purchaseId: string,
  materials: CostedMaterial[],
): Promise<Map<string, number>> {
  const materialIds = materials.map((material) => material.id);
  if (materialIds.length === 0) return new Map();

  const purchases = groupByMaterial(
    await tx
      .select({
        materialId: rawMaterialPurchaseItems.rawMaterialId,
        purchaseId: rawMaterialPurchases.id,
        status: rawMaterialPurchases.status,
        createdAt: rawMaterialPurchases.createdAt,
        usageQty: rawMaterialPurchaseItems.usageQty,
        totalCost: rawMaterialPurchaseItems.totalCost,
      })
      .from(rawMaterialPurchaseItems)
      .innerJoin(
        rawMaterialPurchases,
        eq(rawMaterialPurchases.id, rawMaterialPurchaseItems.purchaseId),
      )
      .where(inArray(rawMaterialPurchaseItems.rawMaterialId, materialIds))
      .orderBy(asc(rawMaterialPurchases.createdAt)),
  );
  const firstPurchaseIds = [
    ...new Set([...purchases.values()].map((rows) => rows[0].purchaseId)),
  ];
  const firstLogs = new Map(
    (
      await tx
        .select({ purchaseId: auditLogs.entityId, after: auditLogs.after })
        .from(auditLogs)
        .where(
          and(
            eq(auditLogs.entityType, AUDIT_ENTITY_TYPES.RAW_MATERIAL_PURCHASE),
            inArray(auditLogs.entityId, firstPurchaseIds),
            eq(auditLogs.action, AUDIT_ACTIONS.RAW_MATERIAL_PURCHASE_CREATE),
          ),
        )
    ).map((row) => [row.purchaseId, row.after]),
  );
  const movements = groupByMaterial(
    await tx
      .select({
        materialId: rawMaterialMovements.rawMaterialId,
        type: rawMaterialMovements.type,
        qtyDelta: rawMaterialMovements.qtyDelta,
        createdAt: rawMaterialMovements.createdAt,
      })
      .from(rawMaterialMovements)
      .where(inArray(rawMaterialMovements.rawMaterialId, materialIds)),
  );
  const priceLogs = groupByMaterial(
    await tx
      .select({
        materialId: auditLogs.entityId,
        before: auditLogs.before,
        after: auditLogs.after,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.entityType, AUDIT_ENTITY_TYPES.RAW_MATERIAL),
          inArray(auditLogs.entityId, materialIds),
          eq(auditLogs.action, AUDIT_ACTIONS.RAW_MATERIAL_UPDATE),
        ),
      ),
  );

  return new Map(
    materials.map((material) => {
      const rows = purchases.get(material.id) ?? [];
      return [
        material.id,
        averageCostWithoutPurchase(purchaseId, material, {
          purchases: rows,
          firstLogAfter: rows[0] && firstLogs.get(rows[0].purchaseId),
          movements: movements.get(material.id) ?? [],
          priceLogs: priceLogs.get(material.id) ?? [],
        }),
      ];
    }),
  );
}

/**
 * Harga rata-rata satu bahan, dihitung ulang dari riwayat seolah nota itu
 * tidak pernah ada. Mengembalikan harga sekarang bila riwayat tidak lengkap
 * atau tidak cocok dengan harga yang tersimpan.
 */
function averageCostWithoutPurchase(
  purchaseId: string,
  material: CostedMaterial,
  history: {
    /** Urut dari nota paling lama. */
    purchases: {
      purchaseId: string;
      status: string;
      createdAt: Date;
      usageQty: number;
      totalCost: number;
    }[];
    /** Isi audit `after` saat nota pertama dibuat. */
    firstLogAfter: unknown;
    movements: { type: string; qtyDelta: number; createdAt: Date }[];
    priceLogs: { before: unknown; after: unknown; createdAt: Date }[];
  },
): number {
  const current = material.avgUnitCostCents;
  const { purchases, movements, priceLogs } = history;
  const first = purchases[0];
  if (!first) return current;

  const firstItems = (
    history.firstLogAfter as
      | { items?: { rawMaterialId: string; previousAvgUnitCostCents?: number }[] }
      | null
      | undefined
  )?.items;
  const startAvg = firstItems?.find(
    (item) => item.rawMaterialId === material.id,
  )?.previousAvgUnitCostCents;
  if (typeof startAvg !== "number") return current;

  const timeline: { at: number; event: CostHistoryEvent }[] = purchases.map(
    (row) => ({
      at: row.createdAt.getTime(),
      event: {
        kind: "PURCHASE",
        purchaseId: row.purchaseId,
        qty: row.usageQty,
        totalCostCents: row.totalCost * 100,
      },
    }),
  );
  for (const row of movements) {
    // Masuk dan batalnya belanja sudah diwakili nota di atas.
    if (row.type === "PURCHASE" || row.type === "PURCHASE_VOID") continue;
    timeline.push({
      at: row.createdAt.getTime(),
      event: { kind: "STOCK", qtyDelta: row.qtyDelta },
    });
  }
  for (const row of priceLogs) {
    const before = (row.before as { avgUnitCostCents?: number } | null)
      ?.avgUnitCostCents;
    const after = (row.after as { avgUnitCostCents?: number } | null)
      ?.avgUnitCostCents;
    if (
      typeof after !== "number" ||
      after === before ||
      row.createdAt < first.createdAt
    ) {
      continue;
    }
    timeline.push({
      at: row.createdAt.getTime(),
      event: { kind: "PRICE_SET", avgUnitCostCents: after },
    });
  }
  timeline.sort((a, b) => a.at - b.at);
  const events = timeline.map((row) => row.event);

  // Nota yang sedang dibatalkan masih ACTIVE dan stoknya belum dikurangi.
  const voidedIds = new Set(
    purchases
      .filter((row) => row.status === "VOID")
      .map((row) => row.purchaseId),
  );
  const recordedQty = events.reduce((total, event) => {
    if (event.kind === "STOCK") return total + event.qtyDelta;
    if (event.kind === "PURCHASE" && !voidedIds.has(event.purchaseId)) {
      return total + event.qty;
    }
    return total;
  }, 0);
  const start = {
    stockQty: material.stockQty + material.kitchenStockQty - recordedQty,
    avgUnitCostCents: startAvg,
  };

  if (replayAverageCostCents(start, events, voidedIds) !== current) {
    return current;
  }
  return replayAverageCostCents(
    start,
    events,
    new Set([...voidedIds, purchaseId]),
  );
}

/**
 * Catat nota belanja bahan: tambah stok, perbarui moving average cost, tulis
 * kartu stok, dan opsional sinkronkan pengeluaran ke Buku Kas Umum.
 */
export async function createRawMaterialPurchase(
  input: PurchaseInput,
  actorId: string,
) {
  const itemIds = input.items.map((item) => item.rawMaterialId);
  if (new Set(itemIds).size !== itemIds.length) {
    throw new ServiceError(
      "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu nota.",
      400,
      { items: "Hapus bahan yang duplikat" },
    );
  }

  return db.transaction(async (tx) => {
    const businessUnitId = await validateBusinessUnit(tx, input.businessUnitId);
    const materialIds = [...new Set(itemIds)].sort();

    const materials = await tx
      .select({
        id: rawMaterials.id,
        name: rawMaterials.name,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        conversionFactor: rawMaterials.conversionFactor,
        stockQty: rawMaterials.stockQty,
        kitchenStockQty: rawMaterials.kitchenStockQty,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
        isActive: rawMaterials.isActive,
        isComplete: rawMaterials.isComplete,
      })
      .from(rawMaterials)
      .where(inArray(rawMaterials.id, materialIds))
      .orderBy(asc(rawMaterials.id))
      .for("update");

    const byId = new Map(materials.map((material) => [material.id, material]));
    if (
      materials.length !== materialIds.length ||
      materials.some((material) => !material.isActive)
    ) {
      throw new ServiceError(
        "Sebagian bahan baku tidak ditemukan atau sudah nonaktif.",
        400,
        { items: "Periksa kembali bahan yang dipilih" },
      );
    }

    const incomplete = materials.find((material) => !material.isComplete);
    if (incomplete) {
      throw new ServiceError(
        `Lengkapi satuan dan isi ${incomplete.name} di Data barang dulu.`,
        409,
        { items: `Data ${incomplete.name} belum lengkap` },
      );
    }

    const lines = input.items.map((item, index) => {
      const material = byId.get(item.rawMaterialId)!;
      const usageQty = toUsageQty(item.purchaseQty, material.conversionFactor);
      if (usageQty === null) {
        throw new ServiceError(
          `Jumlah beli ${material.name} harus pas dalam ${material.usageUnit} utuh.`,
          400,
          {
            [`items.${index}.purchaseQty`]: `Hasilnya harus ${material.usageUnit} utuh, tanpa koma`,
          },
        );
      }
      if (!Number.isSafeInteger(usageQty) || usageQty > 2_147_483_647) {
        throw new ServiceError(
          `Jumlah konversi ${material.name} terlalu besar.`,
          400,
          { items: "Perkecil jumlah beli" },
        );
      }

      const totalCostCents = item.totalCost * 100;
      const unitCostCents = Math.round(totalCostCents / usageQty);
      const newStockQty = material.stockQty + usageQty;
      if (newStockQty > 2_147_483_647) {
        throw new ServiceError(
          `Stok ${material.name} akan melebihi batas sistem.`,
          400,
          { items: "Perkecil jumlah beli" },
        );
      }

      return {
        rawMaterialId: material.id,
        materialName: material.name,
        purchaseUnit: material.purchaseUnit,
        usageUnit: material.usageUnit,
        purchaseQty: item.purchaseQty,
        usageQty,
        totalCost: item.totalCost,
        unitCostCents,
        newStockQty,
        previousAvgUnitCostCents: material.avgUnitCostCents,
        // Satu harga rata-rata berlaku untuk stok gudang dan dapur.
        newAvgUnitCostCents: computeMovingAverageCostCents(
          material.stockQty + material.kitchenStockQty,
          material.avgUnitCostCents,
          usageQty,
          totalCostCents,
        ),
      };
    });

    const totalAmount = lines.reduce((total, line) => total + line.totalCost, 0);
    const supplierName = input.supplierName?.trim() || null;
    const purchaseDate = purchaseDateFrom(
      input.purchaseDate ?? jakartaDateKey(),
    );

    let financeEntryId: string | null = null;
    if (input.recordToFinance !== false) {
      const [entry] = await tx
        .insert(financeEntries)
        .values({
          entryDate: purchaseDate,
          type: "EXPENSE",
          category: "Bahan Baku",
          branchId: null,
          businessUnitId,
          paymentMethod: input.paymentMethod,
          amount: totalAmount,
          description: supplierName
            ? `Belanja bahan baku - ${supplierName}`
            : "Belanja bahan baku dapur",
          note: input.note ?? null,
          createdById: actorId,
        })
        .returning();
      financeEntryId = entry.id;

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.FINANCE_ENTRY_CREATE,
          entityType: AUDIT_ENTITY_TYPES.FINANCE_ENTRY,
          entityId: entry.id,
          reason: "Catat pengeluaran bahan baku dari nota belanja",
          before: {},
          after: financeSnapshot(entry),
        },
        tx,
      );
    }

    const [purchase] = await tx
      .insert(rawMaterialPurchases)
      .values({
        purchaseDate,
        supplierName,
        businessUnitId,
        paymentMethod: input.paymentMethod,
        totalAmount,
        receiptPhotoKey: input.receiptPhotoKey ?? null,
        financeEntryId,
        note: input.note ?? null,
        createdById: actorId,
      })
      .returning();

    await tx.insert(rawMaterialPurchaseItems).values(
      lines.map((line) => ({
        purchaseId: purchase.id,
        rawMaterialId: line.rawMaterialId,
        purchaseQty: line.purchaseQty,
        usageQty: line.usageQty,
        totalCost: line.totalCost,
        unitCostCents: line.unitCostCents,
      })),
    );

    for (const line of lines) {
      await tx
        .update(rawMaterials)
        .set({
          stockQty: line.newStockQty,
          avgUnitCostCents: line.newAvgUnitCostCents,
          updatedAt: new Date(),
        })
        .where(eq(rawMaterials.id, line.rawMaterialId));

      await tx.insert(rawMaterialMovements).values({
        rawMaterialId: line.rawMaterialId,
        type: "PURCHASE",
        qtyDelta: line.usageQty,
        balanceAfter: line.newStockQty,
        unitCostCents: line.unitCostCents,
        referenceType: "PURCHASE",
        referenceId: purchase.id,
        note: supplierName ? `Belanja dari ${supplierName}` : "Belanja bahan baku",
        createdById: actorId,
      });
    }

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_PURCHASE_CREATE,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL_PURCHASE,
        entityId: purchase.id,
        reason: "Catat nota belanja bahan baku",
        before: {},
        after: purchaseSnapshot(purchase, lines),
      },
      tx,
    );

    return {
      ...purchase,
      items: lines.map((line) => ({
        rawMaterialId: line.rawMaterialId,
        rawMaterialName: line.materialName,
        purchaseUnit: line.purchaseUnit,
        usageUnit: line.usageUnit,
        purchaseQty: line.purchaseQty,
        usageQty: line.usageQty,
        totalCost: line.totalCost,
        unitCostCents: line.unitCostCents,
      })),
    };
  });
}

/**
 * Batalkan nota belanja (ACTIVE → VOID): balikkan stok dan harga rata-rata
 * bahan dalam urutan
 * penguncian yang sama, tolak bila bahan sudah terpakai produksi, dan void
 * catatan Buku Kas yang terhubung agar laporan tetap sinkron.
 */
export async function voidRawMaterialPurchase(
  id: string,
  input: PurchaseVoidInput,
  actorId: string,
) {
  const voidReason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [purchase] = await tx
      .select()
      .from(rawMaterialPurchases)
      .where(eq(rawMaterialPurchases.id, id))
      .for("update")
      .limit(1);

    if (!purchase) {
      throw new ServiceError("Nota belanja bahan tidak ditemukan.", 404);
    }
    if (purchase.status === "VOID") {
      throw new ServiceError("Nota belanja bahan sudah dibatalkan.", 409, {
        status: "Nota ini sudah berstatus VOID",
      });
    }

    const items = await tx
      .select({
        rawMaterialId: rawMaterialPurchaseItems.rawMaterialId,
        purchaseQty: rawMaterialPurchaseItems.purchaseQty,
        usageQty: rawMaterialPurchaseItems.usageQty,
        totalCost: rawMaterialPurchaseItems.totalCost,
        unitCostCents: rawMaterialPurchaseItems.unitCostCents,
      })
      .from(rawMaterialPurchaseItems)
      .where(eq(rawMaterialPurchaseItems.purchaseId, id));

    const materialIds = [...new Set(items.map((item) => item.rawMaterialId))].sort();
    const materials =
      materialIds.length > 0
        ? await tx
            .select({
              id: rawMaterials.id,
              name: rawMaterials.name,
              stockQty: rawMaterials.stockQty,
              kitchenStockQty: rawMaterials.kitchenStockQty,
              avgUnitCostCents: rawMaterials.avgUnitCostCents,
            })
            .from(rawMaterials)
            .where(inArray(rawMaterials.id, materialIds))
            .orderBy(asc(rawMaterials.id))
            .for("update")
        : [];
    const materialById = new Map(
      materials.map((material) => [material.id, material]),
    );

    const shortages = items.filter((item) => {
      const material = materialById.get(item.rawMaterialId);
      return !material || material.stockQty < item.usageQty;
    });
    if (shortages.length > 0) {
      const names = shortages.map(
        (item) => materialById.get(item.rawMaterialId)?.name ?? "bahan baku",
      );
      throw new ServiceError(
        `Stok ${[...new Set(names)].join(", ")} di gudang tidak cukup untuk membatalkan nota karena barangnya sudah dikirim atau terpakai.`,
        409,
        {
          reason:
            "Batalkan dulu kiriman ke dapur atau gerobak, atau koreksi lewat stock opname.",
        },
      );
    }

    const newAverages = await averageCostsWithoutPurchase(tx, id, materials);
    // Bahan dalam satu nota selalu unik (divalidasi saat nota dibuat).
    const revertedItems = items.map((item) => {
      const material = materialById.get(item.rawMaterialId)!;
      return {
        ...item,
        previousAvgUnitCostCents: material.avgUnitCostCents,
        newAvgUnitCostCents: newAverages.get(material.id)!,
      };
    });

    const balanceAfter = (item: (typeof items)[number]) =>
      materialById.get(item.rawMaterialId)!.stockQty - item.usageQty;

    if (revertedItems.length > 0) {
      const rows = revertedItems.map(
        (item) =>
          sql`(${item.rawMaterialId}::uuid, ${balanceAfter(item)}::int, ${item.newAvgUnitCostCents}::int)`,
      );
      await tx.execute(sql`
        update raw_materials
        set stock_qty = reverted.stock_qty,
            avg_unit_cost_cents = reverted.avg_cost,
            updated_at = now()
        from (values ${sql.join(rows, sql`, `)}) as reverted(id, stock_qty, avg_cost)
        where raw_materials.id = reverted.id
      `);
      await tx.insert(rawMaterialMovements).values(
        revertedItems.map((item) => ({
          rawMaterialId: item.rawMaterialId,
          type: "PURCHASE_VOID" as const,
          qtyDelta: -item.usageQty,
          balanceAfter: balanceAfter(item),
          unitCostCents: item.unitCostCents,
          referenceType: "PURCHASE",
          referenceId: id,
          note: voidReason,
          createdById: actorId,
        })),
      );
    }

    if (purchase.financeEntryId) {
      const [entry] = await tx
        .select()
        .from(financeEntries)
        .where(eq(financeEntries.id, purchase.financeEntryId))
        .for("update")
        .limit(1);

      if (entry && entry.status === "ACTIVE") {
        const voidedAt = new Date();
        const [voidedEntry] = await tx
          .update(financeEntries)
          .set({
            status: "VOID",
            voidedAt,
            voidedById: actorId,
            voidReason,
            updatedAt: voidedAt,
          })
          .where(eq(financeEntries.id, entry.id))
          .returning();

        await recordAudit(
          {
            actorId,
            action: AUDIT_ACTIONS.FINANCE_ENTRY_VOID,
            entityType: AUDIT_ENTITY_TYPES.FINANCE_ENTRY,
            entityId: entry.id,
            reason: voidReason,
            before: financeSnapshot(entry),
            after: financeSnapshot(voidedEntry),
          },
          tx,
        );
      }
    }

    const voidedAt = new Date();
    const [voided] = await tx
      .update(rawMaterialPurchases)
      .set({
        status: "VOID",
        voidedAt,
        voidedById: actorId,
        voidReason,
        updatedAt: voidedAt,
      })
      .where(eq(rawMaterialPurchases.id, id))
      .returning();

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.RAW_MATERIAL_PURCHASE_VOID,
        entityType: AUDIT_ENTITY_TYPES.RAW_MATERIAL_PURCHASE,
        entityId: id,
        reason: voidReason,
        before: purchaseSnapshot(purchase, items),
        after: purchaseSnapshot(voided, revertedItems),
      },
      tx,
    );

    return voided;
  });
}
