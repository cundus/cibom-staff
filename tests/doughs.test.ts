// Butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/doughs.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { eq, inArray } from "drizzle-orm";
import { parseUsageInput, splitByWeight } from "../src/lib/inventory";
import {
  doughBatchCreateSchema,
  productUpdateSchema,
} from "../src/lib/validation";

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("pembagian bahan selalu berjumlah persis", () => {
  assert.deepEqual(splitByWeight(8000, [60, 40]), [4800, 3200]);
  assert.deepEqual(splitByWeight(10, [1, 1, 1]), [4, 3, 3]);
  assert.deepEqual(splitByWeight(1, [1, 5]), [0, 1]);
  assert.deepEqual(splitByWeight(5, [0, 0]), [0, 0]);
});

test("jumlah bahan yang diketik dapur dibaca benar", () => {
  assert.equal(parseUsageInput("2,5", "kg"), 2_500);
  assert.equal(parseUsageInput("10", "kg"), 10_000);
  assert.equal(parseUsageInput("0,0001", "kg"), null);
  assert.equal(parseUsageInput("1.000", "base"), 1_000);
  assert.equal(parseUsageInput("125", "base"), 125);
  assert.equal(parseUsageInput("12,5", "base"), null);
  assert.equal(parseUsageInput("0", "base"), null);
});

test("ubah produk tanpa HPP tidak mengubah HPP menjadi nol", () => {
  const product = {
    name: "Cimol",
    category: "Gorengan",
    sellPrice: 10_000,
    isActive: true,
  };
  assert.equal(productUpdateSchema.parse(product).hpp, undefined);
  assert.equal(productUpdateSchema.parse({ ...product, hpp: 0 }).hpp, 0);
});

test("catatan adonan wajib berisi bahan dan hasil", () => {
  const id = randomUUID();
  const valid = {
    doughId: id,
    materials: [{ rawMaterialId: id, qtyUsed: 5_000 }],
    outputs: [{ productId: id, qtyProduced: 60 }],
  };
  assert.equal(doughBatchCreateSchema.safeParse(valid).success, true);
  for (const patch of [
    { materials: [] },
    { outputs: [] },
    { outputs: [...valid.outputs, ...valid.outputs] },
  ]) {
    assert.equal(
      doughBatchCreateSchema.safeParse({ ...valid, ...patch }).success,
      false,
    );
  }
});

test("satu adonan menjadi stok beberapa menu dan bisa dibatalkan utuh", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db } = await import("../src/db");
  const s = await import("../src/db/schema");
  const { saveDough } = await import("../src/services/doughs");
  const { createDoughBatch, createProductionBatch, voidProductionBatch } =
    await import("../src/services/production-batches");
  const { listLatestDoughResults } = await import("../src/queries/doughs");
  const { listProductionBatches } = await import(
    "../src/queries/production-batches"
  );
  try {
    await db.select().from(s.doughs).limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }

  const tag = randomUUID();
  const actor = randomUUID();
  const [cimol, cirambay, lain] = [randomUUID(), randomUUID(), randomUUID()];
  const [aci, terigu] = [randomUUID(), randomUUID()];
  const productIds = [cimol, cirambay, lain];
  const materialIds = [aci, terigu];
  await db.insert(s.users).values({
    id: actor,
    name: `QA ${tag}`,
    username: `qa-${tag}`,
    passwordHash: "x",
    role: "OWNER",
  });
  await db
    .insert(s.products)
    .values(
      productIds.map((id) => ({ id, name: `QA ${id}`, sellPrice: 10_000 })),
    );
  await db.insert(s.rawMaterials).values(
    materialIds.map((id) => ({
      id,
      name: `QA ${id}`,
      purchaseUnit: "kg",
      usageUnit: "gram",
      conversionFactor: 1000,
      stockQty: 10_000,
      avgUnitCostCents: id === aci ? 2_000 : 1_000,
    })),
  );
  const stock = async () => {
    const rows = await db
      .select({ id: s.rawMaterials.id, qty: s.rawMaterials.stockQty })
      .from(s.rawMaterials)
      .where(inArray(s.rawMaterials.id, materialIds));
    const byId = new Map(rows.map((row) => [row.id, row.qty]));
    return [byId.get(aci), byId.get(terigu)];
  };

  const doughIds: string[] = [];
  t.after(async () => {
    await db
      .delete(s.rawMaterialMovements)
      .where(inArray(s.rawMaterialMovements.rawMaterialId, materialIds));
    await db
      .delete(s.productionBatches)
      .where(inArray(s.productionBatches.productId, productIds));
    if (doughIds.length > 0) {
      await db
        .delete(s.doughBatches)
        .where(inArray(s.doughBatches.doughId, doughIds));
      await db.delete(s.doughs).where(inArray(s.doughs.id, doughIds));
    }
    await db.delete(s.products).where(inArray(s.products.id, productIds));
    await db
      .delete(s.rawMaterials)
      .where(inArray(s.rawMaterials.id, materialIds));
    await db.delete(s.auditLogs).where(eq(s.auditLogs.actorId, actor));
    await db.delete(s.users).where(eq(s.users.id, actor));
  });

  const base = { isActive: true, materialIds };
  const { id: doughId } = await saveDough(
    { ...base, name: `Adonan ${tag}`, productIds: [cimol, cirambay] },
    actor,
  );
  doughIds.push(doughId);
  await assert.rejects(
    saveDough({ ...base, name: `Lain ${tag}`, productIds: [cimol] }, actor),
    /sudah masuk/,
  );
  await assert.rejects(
    saveDough(
      { ...base, name: `ADONAN ${tag}`, productIds: [lain] },
      actor,
    ),
    /Nama adonan sudah dipakai/,
  );

  const record = (overrides = {}) =>
    createDoughBatch(
      {
        doughId,
        materials: [
          { rawMaterialId: aci, qtyUsed: 4_000 },
          { rawMaterialId: terigu, qtyUsed: 2_000 },
        ],
        outputs: [
          { productId: cimol, qtyProduced: 60, qtyRejected: 0 },
          { productId: cirambay, qtyProduced: 40, qtyRejected: 2 },
        ],
        ...overrides,
      },
      actor,
    );

  await assert.rejects(
    record({ outputs: [{ productId: lain, qtyProduced: 1, qtyRejected: 0 }] }),
    /bukan hasil/,
  );
  assert.deepEqual(await stock(), [10_000, 10_000]);

  // 4 kg x Rp20/g + 2 kg x Rp10/g = Rp100.000 untuk 100 porsi.
  const first = await record();
  assert.deepEqual(await stock(), [6_000, 8_000]);
  assert.equal(
    first.batches.reduce((sum, batch) => sum + batch.totalMaterialCost, 0),
    100_000,
  );
  assert.deepEqual(first.batches.map((batch) => batch.unitHpp), [1_000, 1_000]);

  const listed = await listProductionBatches({ productId: cimol });
  assert.equal(listed.rows[0].doughName, `Adonan ${tag}`);
  assert.equal(listed.rows[0].doughPortions, 100);

  const latest = async () =>
    (await listLatestDoughResults()).find((row) => row.doughId === doughId);
  assert.equal((await latest())?.portions, 100);
  assert.equal((await latest())?.totalCost, 100_000);

  // Membatalkan satu menu membatalkan seluruh adonan.
  await voidProductionBatch(
    first.batches[0].id,
    { reason: "Salah catat adonan" },
    actor,
  );
  assert.deepEqual(await stock(), [10_000, 10_000]);
  const voided = await db
    .select({ status: s.productionBatches.status })
    .from(s.productionBatches)
    .where(eq(s.productionBatches.doughBatchId, first.id));
  assert.deepEqual(voided.map((row) => row.status), ["VOID", "VOID"]);
  assert.equal(await latest(), undefined);

  // Bila satu menu sudah dikirim, semuanya ditolak dan stok tidak berubah.
  const second = await record();
  await db
    .update(s.productionBatches)
    .set({ qtyRemaining: 30 })
    .where(eq(s.productionBatches.id, second.batches[1].id));
  await assert.rejects(
    voidProductionBatch(
      second.batches[0].id,
      { reason: "Salah catat adonan" },
      actor,
    ),
    /sudah dikirim ke cabang/,
  );
  assert.deepEqual(await stock(), [6_000, 8_000]);

  // Stok tercatat kurang: tetap bisa dicatat, stok minus, HPP tetap benar.
  // 7 kg x Rp20/g = Rp140.000 untuk 100 porsi.
  const minus = await record({
    materials: [{ rawMaterialId: aci, qtyUsed: 7_000 }],
  });
  assert.deepEqual(await stock(), [-1_000, 8_000]);
  assert.deepEqual(minus.batches.map((batch) => batch.unitHpp), [1_400, 1_400]);
  await voidProductionBatch(
    minus.batches[0].id,
    { reason: "Salah catat adonan" },
    actor,
  );
  assert.deepEqual(await stock(), [6_000, 8_000]);

  // Pencatatan biasa tetap jalan, dan pembatalannya tidak menyentuh batch lain.
  const single = await createProductionBatch(
    {
      productId: lain,
      qtyProduced: 10,
      qtyRejected: 0,
      materials: [{ rawMaterialId: aci, qtyUsed: 1_000 }],
    },
    actor,
  );
  assert.equal(single.doughBatchId, null);
  await voidProductionBatch(
    single.id,
    { reason: "Salah catat produk" },
    actor,
  );
  assert.deepEqual(await stock(), [6_000, 8_000]);
});
