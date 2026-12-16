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

test("permintaan dapur memindahkan stok gudang ke dapur", async (t) => {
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
  const [aci, outletOnly] = await db
    .insert(rawMaterials)
    .values([
      { name: `${tag} aci`, ...unit, stockQty: 5000, avgUnitCostCents: 2000 },
      { name: `${tag} saus`, ...unit, stockQty: 1000, usedIn: "OUTLET" },
    ])
    .returning();
  const [product] = await db
    .insert(products)
    .values({ name: `${tag} cimol`, sellPrice: 6000, hpp: 0 })
    .returning();

  const stock = async () => {
    const [row] = await db
      .select()
      .from(rawMaterials)
      .where(eq(rawMaterials.id, aci.id));
    return [row.stockQty, row.kitchenStockQty, row.avgUnitCostCents];
  };
  const request = (requestedQty: number, rawMaterialId = aci.id) =>
    service.createKitchenRequest(
      { items: [{ rawMaterialId, requestedQty }] },
      actor.id,
    );
  const send = (id: string, sentQty: number) =>
    service.sendKitchenRequest(
      id,
      { items: [{ rawMaterialId: aci.id, sentQty }] },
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
    // Barang khusus gerobak tidak bisa diminta dapur.
    await assert.rejects(request(100, outletOnly.id), /hanya untuk gerobak/);

    // Meminta belum mengubah stok, dan produksi tidak bisa memakai stok gudang.
    const first = await request(3000);
    assert.deepEqual(await stock(), [5000, 0, 2000]);
    await assert.rejects(produce(100), /Stok dapur .* tidak cukup/);

    // Kiriman tidak boleh kosong semua.
    await assert.rejects(send(first.id, 0), /Semua jumlahnya 0/);

    await send(first.id, 2000);
    assert.deepEqual(await stock(), [3000, 2000, 2000]);
    await assert.rejects(send(first.id, 2000), /sudah diproses/);
    await assert.rejects(
      service.cancelKitchenRequest(first.id, "Sudah tidak perlu", actor.id),
      /sudah diproses/,
    );

    // Produksi memotong stok dapur saja.
    const batch = await produce(500);
    assert.deepEqual(await stock(), [3000, 1500, 2000]);
    await assert.rejects(
      service.voidKitchenRequest(first.id, "Salah jumlah kirim", actor.id),
      /tidak bisa dibatalkan/,
    );
    await voidProductionBatch(
      batch.id,
      { reason: "Salah pilih produk" },
      actor.id,
    );
    assert.deepEqual(await stock(), [3000, 2000, 2000]);

    // Harga rata-rata memakai stok gudang + dapur: (5000×20 + 5000×40) / 10000.
    await createRawMaterialPurchase(
      {
        paymentMethod: "CASH",
        recordToFinance: false,
        items: [{ rawMaterialId: aci.id, purchaseQty: 5, totalCost: 200_000 }],
      } as Parameters<typeof createRawMaterialPurchase>[0],
      actor.id,
    );
    assert.deepEqual(await stock(), [8000, 2000, 3000]);

    // Kiriman yang masih utuh bisa dibatalkan.
    await service.voidKitchenRequest(first.id, "Salah jumlah kirim", actor.id);
    assert.deepEqual(await stock(), [10000, 0, 3000]);

    // Stock opname berlaku untuk tempat yang dipilih.
    await adjustRawMaterialStock(
      aci.id,
      { location: "KITCHEN", newStockQty: 300, reason: "Hitung ulang dapur" },
      actor.id,
    );
    assert.deepEqual(await stock(), [10000, 300, 3000]);

    // Dua admin mengirim bersamaan: hanya satu yang berhasil.
    const second = await request(1000);
    const results = await Promise.allSettled([
      send(second.id, 1000),
      send(second.id, 1000),
    ]);
    assert.equal(
      results.filter((result) => result.status === "fulfilled").length,
      1,
    );
    assert.deepEqual(await stock(), [9000, 1300, 3000]);

    // Kartu stok tiap tempat cocok dengan saldo akhirnya.
    const movements = await db
      .select()
      .from(rawMaterialMovements)
      .where(eq(rawMaterialMovements.rawMaterialId, aci.id));
    const sum = (location: string) =>
      movements
        .filter((row) => row.location === location)
        .reduce((total, row) => total + row.qtyDelta, 0);
    assert.equal(5000 + sum("WAREHOUSE"), 9000);
    assert.equal(sum("KITCHEN"), 1300);

    // Gudang tetap bisa mengirim walau stok tercatat kurang; saldonya minus.
    const third = await request(10_000);
    await send(third.id, 10_000);
    assert.deepEqual(await stock(), [-1000, 11_300, 3000]);
    await service.voidKitchenRequest(third.id, "Salah jumlah kirim", actor.id);
    assert.deepEqual(await stock(), [9000, 1300, 3000]);

    // Belanja menutup minus, lalu stock opname memakai hitungan fisik.
    const fourth = await request(10_000);
    await send(fourth.id, 10_000);
    await createRawMaterialPurchase(
      {
        paymentMethod: "CASH",
        recordToFinance: false,
        items: [{ rawMaterialId: aci.id, purchaseQty: 5, totalCost: 150_000 }],
      } as Parameters<typeof createRawMaterialPurchase>[0],
      actor.id,
    );
    assert.deepEqual(await stock(), [4000, 11_300, 3000]);
    const fifth = await request(6000);
    await send(fifth.id, 6000);
    assert.deepEqual(await stock(), [-2000, 17_300, 3000]);
    await adjustRawMaterialStock(
      aci.id,
      { location: "WAREHOUSE", newStockQty: 0, reason: "Hitung ulang gudang" },
      actor.id,
    );
    assert.deepEqual(await stock(), [0, 17_300, 3000]);
  } finally {
    await db
      .delete(kitchenRequests)
      .where(eq(kitchenRequests.requestedById, actor.id));
    await db
      .delete(rawMaterialMovements)
      .where(eq(rawMaterialMovements.rawMaterialId, aci.id));
    await db
      .delete(schema.rawMaterialPurchases)
      .where(eq(schema.rawMaterialPurchases.createdById, actor.id));
    await db
      .delete(schema.productionBatches)
      .where(eq(schema.productionBatches.productId, product.id));
    await db.delete(products).where(eq(products.id, product.id));
    await db
      .delete(rawMaterials)
      .where(inArray(rawMaterials.id, [aci.id, outletOnly.id]));
    await db
      .delete(schema.auditLogs)
      .where(eq(schema.auditLogs.actorId, actor.id));
    await db.delete(schema.users).where(eq(schema.users.id, actor.id));
  }
});
