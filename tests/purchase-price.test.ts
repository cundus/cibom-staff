// Butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/purchase-price.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("membatalkan nota mengembalikan harga rata-rata", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db } = await import("../src/db");
  const schema = await import("../src/db/schema");
  const { rawMaterialMovements, rawMaterialPurchases, rawMaterials } = schema;
  try {
    await db.select().from(rawMaterials).limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }
  const { createRawMaterialPurchase, voidRawMaterialPurchase } = await import(
    "../src/services/raw-material-purchases"
  );
  const { adjustRawMaterialStock, updateRawMaterialStockSettings } =
    await import("../src/services/raw-materials");

  const tag = `ZZ ${randomUUID().slice(0, 8)}`;
  const [actor] = await db
    .insert(schema.users)
    .values({
      name: tag,
      username: `zz-${randomUUID().slice(0, 8)}`,
      passwordHash: "x",
      role: "ADMIN",
    })
    .returning();
  const [item] = await db
    .insert(rawMaterials)
    .values({
      name: `${tag} kresek`,
      purchaseUnit: "pak",
      usageUnit: "lembar",
      conversionFactor: 100,
      avgUnitCostCents: 14_000,
    })
    .returning();

  const [other] = await db
    .insert(rawMaterials)
    .values({
      name: `${tag} saus`,
      purchaseUnit: "botol",
      usageUnit: "ml",
      conversionFactor: 10,
      avgUnitCostCents: 700,
    })
    .returning();

  const state = async (id = item.id) => {
    const [row] = await db
      .select()
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id));
    return [row.stockQty, row.avgUnitCostCents];
  };
  const buy = (totalCost: number) =>
    createRawMaterialPurchase(
      {
        paymentMethod: "CASH",
        recordToFinance: false,
        items: [{ rawMaterialId: item.id, purchaseQty: 1, totalCost }],
      },
      actor.id,
    );
  const cancel = (id: string) =>
    voidRawMaterialPurchase(id, { reason: "Salah ketik harga" }, actor.id);
  const count = (newStockQty: number) =>
    adjustRawMaterialStock(
      item.id,
      { newStockQty, location: "WAREHOUSE", reason: "Hitung fisik" },
      actor.id,
    );

  try {
    // Satu-satunya nota dibatalkan: kembali ke harga awal, bukan 0.
    const typo = await buy(150_000);
    assert.deepEqual(await state(), [100, 150_000]);
    await cancel(typo.id);
    assert.deepEqual(await state(), [0, 14_000]);

    // Nota tengah dibatalkan walau sudah ada pemakaian dan nota sesudahnya.
    const first = await buy(15_000);
    const second = await buy(170_000);
    assert.deepEqual(await state(), [200, 92_500]);
    await count(150);
    const third = await buy(17_000);
    await cancel(second.id);
    // Sisa 50 @ 150 + 100 @ 170.
    assert.deepEqual(await state(), [150, 16_333]);

    // Membatalkan nota lain tidak menghidupkan lagi nota yang sudah batal.
    await cancel(third.id);
    assert.deepEqual(await state(), [50, 15_000]);

    // Harga yang diatur manual setelah nota tidak ditimpa.
    const last = await buy(30_000);
    await updateRawMaterialStockSettings(
      item.id,
      { minStockQty: 0, avgUnitCostCents: 12_300 },
      actor.id,
    );
    await cancel(last.id);
    assert.deepEqual(await state(), [50, 12_300]);

    // Satu nota berisi beberapa bahan: tiap bahan kembali ke angkanya sendiri.
    const mixed = await createRawMaterialPurchase(
      {
        paymentMethod: "CASH",
        recordToFinance: false,
        items: [
          { rawMaterialId: item.id, purchaseQty: 2, totalCost: 40_000 },
          { rawMaterialId: other.id, purchaseQty: 3, totalCost: 6_000 },
        ],
      },
      actor.id,
    );
    assert.deepEqual(await state(other.id), [30, 20_000]);
    await cancel(mixed.id);
    assert.deepEqual(await state(), [50, 12_300]);
    assert.deepEqual(await state(other.id), [0, 700]);
    const voided = await db
      .select()
      .from(rawMaterialMovements)
      .where(eq(rawMaterialMovements.referenceId, mixed.id));
    assert.deepEqual(
      voided
        .filter((row) => row.type === "PURCHASE_VOID")
        .map((row) => [row.rawMaterialId, row.qtyDelta, row.balanceAfter])
        .sort((a, b) => Number(a[1]) - Number(b[1])),
      [
        [item.id, -200, 50],
        [other.id, -30, 0],
      ],
    );

    // Barang sudah terpakai: pembatalan tetap ditolak dan harga tidak berubah.
    await assert.rejects(cancel(first.id), /tidak cukup/);
    assert.deepEqual(await state(), [50, 12_300]);
  } finally {
    await db
      .delete(schema.auditLogs)
      .where(eq(schema.auditLogs.actorId, actor.id));
    await db
      .delete(rawMaterialMovements)
      .where(inArray(rawMaterialMovements.rawMaterialId, [item.id, other.id]));
    await db
      .delete(rawMaterialPurchases)
      .where(eq(rawMaterialPurchases.createdById, actor.id));
    await db
      .delete(rawMaterials)
      .where(inArray(rawMaterials.id, [item.id, other.id]));
    await db.delete(schema.users).where(eq(schema.users.id, actor.id));
  }
});
