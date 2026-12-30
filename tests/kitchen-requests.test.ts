// Butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/kitchen-requests.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("produksi dan pemakaian dapur memotong satu stok gudang", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db } = await import("../src/db");
  const schema = await import("../src/db/schema");
  const { kitchenRequests, products, rawMaterialMovements, rawMaterials } =
    schema;
  try {
    await db.select({ id: kitchenRequests.id }).from(kitchenRequests).limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }

  const service = await import("../src/services/kitchen-requests");
  const { createProductionBatch, voidProductionBatch } = await import(
    "../src/services/production-batches"
  );
  const { adjustRawMaterialStock } = await import(
    "../src/services/raw-materials"
  );
  const { createRawMaterialPurchase } = await import(
    "../src/services/raw-material-purchases"
  );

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
  const unit = { purchaseUnit: "kg", usageUnit: "gram", conversionFactor: 1000 };
  const [aci, gas, outletOnly] = await db
    .insert(rawMaterials)
    .values([
      { name: `${tag} aci`, ...unit, stockQty: 5000, avgUnitCostCents: 2000 },
      {
        name: `${tag} gas`,
        purchaseUnit: "tabung",
        usageUnit: "tabung",
        category: "CONSUMABLE",
        usedIn: "BOTH",
        stockQty: 2,
        avgUnitCostCents: 2_400_000,
      },
      { name: `${tag} saus`, ...unit, stockQty: 1000, usedIn: "OUTLET" },
    ])
    .returning();
  const [product] = await db
    .insert(products)
    .values({ name: `${tag} cimol`, sellPrice: 6000, hpp: 0 })
    .returning();

  const stock = async (id = aci.id) => {
    const [row] = await db
      .select()
      .from(rawMaterials)
      .where(eq(rawMaterials.id, id));
    assert.equal(row.kitchenStockQty, 0);
    return [row.stockQty, row.avgUnitCostCents];
  };
  const pakai = (qty: number, rawMaterialId = gas.id) =>
    service.recordKitchenUsage({ items: [{ rawMaterialId, qty }] }, actor.id);
  const buy = (purchaseQty: number, totalCost: number) =>
    createRawMaterialPurchase(
      {
        paymentMethod: "CASH",
        recordToFinance: false,
        items: [{ rawMaterialId: aci.id, purchaseQty, totalCost }],
      } as Parameters<typeof createRawMaterialPurchase>[0],
      actor.id,
    );
  const produce = (qtyUsed: number) =>
    createProductionBatch(
      {
        productId: product.id,
        qtyProduced: 10,
        qtyRejected: 0,
        materials: [{ rawMaterialId: aci.id, qtyUsed }],
      },
      actor.id,
    );

  try {
    // Produksi langsung memotong stok gudang; 4.000 gram x Rp20 / 10 porsi.
    const batch = await produce(4000);
    assert.deepEqual(await stock(), [1000, 2000]);
    assert.equal(batch.totalMaterialCost, 80_000);
    assert.equal(batch.unitHpp, 8_000);

    // Stok tercatat kurang tetap bisa produksi, HPP memakai harga yang sama.
    const second = await produce(3000);
    assert.deepEqual(await stock(), [-2000, 2000]);
    assert.equal(second.unitHpp, 6_000);
    await voidProductionBatch(
      second.id,
      { reason: "Salah pilih produk" },
      actor.id,
    );
    assert.deepEqual(await stock(), [1000, 2000]);

    // Rata-rata dari sisa stok: (1000 x Rp20 + 4000 x Rp40) / 5000 = Rp36.
    await buy(4, 160_000);
    assert.deepEqual(await stock(), [5000, 3600]);
    const third = await produce(1000);
    assert.equal(third.unitHpp, 3_600);
    assert.deepEqual(await stock(), [4000, 3600]);

    // Stock opname hanya satu angka.
    await adjustRawMaterialStock(
      aci.id,
      { newStockQty: 4500, reason: "Hitung stok fisik" },
      actor.id,
    );
    assert.deepEqual(await stock(), [4500, 3600]);

    // Pemakaian dapur: bahan produksi dan barang khusus gerobak ditolak.
    await assert.rejects(pakai(100, aci.id), /Catat produksi/);
    await assert.rejects(pakai(100, outletOnly.id), /hanya untuk gerobak/);
    const usage = await pakai(3);
    assert.deepEqual(await stock(gas.id), [-1, 2_400_000]);

    // Dibatalkan dua kali bersamaan: stok hanya kembali sekali.
    const voids = await Promise.allSettled([
      service.voidKitchenUsage(usage.id, "Salah mengisi jumlah", actor.id),
      service.voidKitchenUsage(usage.id, "Salah mengisi jumlah", actor.id),
    ]);
    assert.equal(
      voids.filter((result) => result.status === "fulfilled").length,
      1,
    );
    assert.deepEqual(await stock(gas.id), [2, 2_400_000]);

    // Kartu stok cocok dengan saldo akhir dan semuanya di gudang.
    const movements = await db
      .select()
      .from(rawMaterialMovements)
      .where(inArray(rawMaterialMovements.rawMaterialId, [aci.id, gas.id]));
    assert.ok(movements.every((row) => row.location === "WAREHOUSE"));
    const sum = (id: string) =>
      movements
        .filter((row) => row.rawMaterialId === id)
        .reduce((total, row) => total + row.qtyDelta, 0);
    assert.equal(5000 + sum(aci.id), 4500);
    assert.equal(sum(gas.id), 0);
  } finally {
    await db
      .delete(kitchenRequests)
      .where(eq(kitchenRequests.requestedById, actor.id));
    await db
      .delete(rawMaterialMovements)
      .where(inArray(rawMaterialMovements.rawMaterialId, [aci.id, gas.id]));
    await db
      .delete(schema.rawMaterialPurchases)
      .where(eq(schema.rawMaterialPurchases.createdById, actor.id));
    await db
      .delete(schema.productionBatches)
      .where(eq(schema.productionBatches.productId, product.id));
    await db.delete(products).where(eq(products.id, product.id));
    await db
      .delete(rawMaterials)
      .where(inArray(rawMaterials.id, [aci.id, gas.id, outletOnly.id]));
    await db
      .delete(schema.auditLogs)
      .where(eq(schema.auditLogs.actorId, actor.id));
    await db.delete(schema.users).where(eq(schema.users.id, actor.id));
  }
});
