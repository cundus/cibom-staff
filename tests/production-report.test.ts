// Butuh PostgreSQL lokal; bagian halaman juga butuh server lokal.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before } from "node:test";
import { eq, inArray, like } from "drizzle-orm";
import { SignJWT } from "jose";
import { db } from "../src/db";
import * as s from "../src/db/schema";
import { replayProductHpp } from "../src/lib/inventory";
import { getProductionReport } from "../src/queries/production-report";
import { saveDough } from "../src/services/doughs";
import {
  createDoughBatch,
  createProductionBatch,
  voidProductionBatch,
} from "../src/services/production-batches";
import { updateProduct } from "../src/services/products";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const tag = `ZZ ${randomUUID().slice(0, 8)}`;
const [owner, admin, cook] = [randomUUID(), randomUUID(), randomUUID()];
const [cimol, cirambay, lain] = [randomUUID(), randomUUID(), randomUUID()];
const aci = randomUUID();
const productIds = [cimol, cirambay, lain];
let doughId = "";

// Tanggal lama supaya tidak bercampur dengan data uji lain.
const [day1, day2, day3] = ["2025-03-03", "2025-03-04", "2025-03-05"];

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  await db.insert(s.users).values(
    ([[owner, "OWNER"], [admin, "ADMIN"], [cook, "STAFF_PRODUKSI"]] as const).map(
      ([id, role]) => ({ id, name: tag, username: id, passwordHash: "x", role }),
    ),
  );
  await db.insert(s.products).values(
    [cimol, cirambay, lain].map((id, index) => ({
      id,
      name: `${tag} ${["cimol", "cirambay", "lain"][index]}`,
      sellPrice: 6_000,
      hpp: 2_100,
    })),
  );
  await db.insert(s.rawMaterials).values({
    id: aci,
    name: `${tag} aci`,
    purchaseUnit: "kg",
    usageUnit: "gram",
    conversionFactor: 1000,
    stockQty: 100_000,
    avgUnitCostCents: 2_000,
  });
  ({ id: doughId } = await saveDough(
    {
      name: `${tag} adonan`,
      isActive: true,
      materialIds: [aci],
      productIds: [cimol, cirambay],
    },
    owner,
  ));
});

after(async () => {
  await db.delete(s.kitchenCosts).where(like(s.kitchenCosts.name, `${tag}%`));
  await db.delete(s.rawMaterialMovements).where(eq(s.rawMaterialMovements.rawMaterialId, aci));
  await db.delete(s.productionBatches).where(inArray(s.productionBatches.productId, productIds));
  await db.delete(s.doughBatches).where(eq(s.doughBatches.doughId, doughId));
  await db.delete(s.doughs).where(eq(s.doughs.id, doughId));
  await db.delete(s.products).where(inArray(s.products.id, productIds));
  await db.delete(s.rawMaterials).where(eq(s.rawMaterials.id, aci));
  await db.delete(s.auditLogs).where(eq(s.auditLogs.actorId, owner));
  await db.delete(s.users).where(inArray(s.users.id, [owner, admin, cook]));
});

const record = (day: string, grams: number, cimolQty: number, cirambayQty: number) =>
  createDoughBatch(
    {
      doughId,
      productionDate: day,
      materials: [{ rawMaterialId: aci, qtyUsed: grams }],
      outputs: [
        { productId: cimol, qtyProduced: cimolQty, qtyRejected: 3 },
        { productId: cirambay, qtyProduced: cirambayQty, qtyRejected: 0 },
      ],
    },
    owner,
  );
const hpp = async (id = cimol) =>
  (await db.select({ hpp: s.products.hpp }).from(s.products).where(eq(s.products.id, id)))[0].hpp;
const report = (fromKey = day1, toKey = day3, includeKitchenCost = false) =>
  getProductionReport({ fromKey, toKey, includeKitchenCost });
const cancel = (batch: { batches: { id: string }[] }) =>
  voidProductionBatch(batch.batches[0].id, { reason: "Salah catat adonan" }, owner);

test("HPP dihitung ulang tanpa batch yang batal", () => {
  const a = { qtyProduced: 100, totalMaterialCost: 100_000, existingQty: 0, createdAt: 1, voidedAt: null };
  const b = { qtyProduced: 100, totalMaterialCost: 200_000, existingQty: 100, createdAt: 2, voidedAt: null };
  assert.equal(replayProductHpp(500, []), 500);
  assert.equal(replayProductHpp(500, [b, a]), 1_500);
  assert.equal(replayProductHpp(500, [a, { ...b, voidedAt: 3 }]), 1_000);
  // Porsi batch batal tidak lagi dihitung sebagai stok saat batch kedua dibuat.
  assert.equal(replayProductHpp(500, [{ ...a, voidedAt: 3 }, b]), 2_000);
  // Sudah batal sebelum batch kedua: stoknya memang tidak ikut tercatat.
  assert.equal(
    replayProductHpp(500, [{ ...a, voidedAt: 1.5 }, { ...b, existingQty: 100 }]),
    1_250,
  );
});

test("modal tiap hari berbeda, tersimpan, dan batal mengembalikan HPP", async () => {
  // 5 kg x Rp20/g = 100.000 untuk 200 porsi = 500; lalu 7 kg untuk 200 = 700.
  const first = await record(day1, 5_000, 150, 50);
  assert.equal(await hpp(), 500);
  await db.update(s.rawMaterials).set({ avgUnitCostCents: 3_000 }).where(eq(s.rawMaterials.id, aci));
  await record(day2, 7_000, 150, 50);
  assert.equal(await hpp(), 775);

  let result = await report();
  assert.deepEqual(
    result.days.map((day) => [day.day, day.produced, day.rejected, day.materialCost, day.materialPerPortion]),
    [
      [day2, 200, 3, 210_000, 1_050],
      [day1, 200, 3, 100_000, 500],
    ],
  );
  assert.deepEqual(result.days[0].records[0].materials.map((item) => item.qtyUsed), [7_000]);
  assert.equal(result.days[0].records.length, 1);
  assert.equal(result.days[0].records[0].outputs.length, 2);
  assert.equal(result.totals.materialCost, 310_000);
  assert.equal(result.totals.materialPerPortion, 775);
  assert.equal(result.totals.kitchenCost, null);
  assert.equal((await report(day1, day1)).days.length, 1);

  // Salah catat lalu dibatalkan: HPP kedua menu kembali.
  const wrong = await record(day3, 70_000, 100, 100);
  assert.notEqual(await hpp(), 775);
  await cancel(wrong);
  assert.equal(await hpp(), 775);
  assert.equal(await hpp(cirambay), 775);

  // Yang dibatalkan catatan lama: tersisa produksi kedua saja.
  await cancel(first);
  assert.equal(await hpp(), 1_050);

  result = await report();
  assert.deepEqual(result.days.map((day) => [day.day, day.produced]), [
    [day3, 0],
    [day2, 200],
    [day1, 0],
  ]);
  assert.equal(result.productionDayCount, 1);
  assert.equal(result.totals.materialCost, 210_000);
  assert.equal(result.days[0].records[0].voided?.reason, "Salah catat adonan");
});

test("HPP yang diisi manual tidak tertimpa saat batal", async () => {
  const material = [{ rawMaterialId: aci, qtyUsed: 1_000 }];
  const batch = await createProductionBatch(
    { productId: lain, qtyProduced: 10, qtyRejected: 0, materials: material, productionDate: "2025-04-01" },
    owner,
  );
  assert.equal(await hpp(lain), 3_000);
  await updateProduct(
    lain,
    { name: `${tag} lain`, category: "Gorengan", sellPrice: 6_000, hpp: 1_234, isActive: true },
    owner,
  );
  await voidProductionBatch(batch.id, { reason: "Salah catat produk" }, owner);
  assert.equal(await hpp(lain), 1_234);
});

test("menu tanpa bahan dan biaya dapur dihitung terpisah", async () => {
  await createProductionBatch(
    { productId: lain, qtyProduced: 40, qtyRejected: 0, materials: [], productionDate: day2 },
    owner,
  );
  const [cost] = await db.insert(s.kitchenCosts).values({ category: "GAJI", name: `${tag} gaji` }).returning();
  await db.insert(s.kitchenCostRates).values({ costId: cost.id, monthlyAmount: 3_000_000, startMonth: "2025-03" });
  const { productionDays } = (await db.select().from(s.kitchenSettings))[0] ?? { productionDays: 30 };

  const { days } = await report(day2, day2, true);
  assert.equal(days[0].produced, 240);
  assert.equal(days[0].uncostedPortions, 40);
  assert.equal(days[0].materialPerPortion, 1_050);
  // Bahan dari porsi yang tercatat, dapur dibagi semua porsi.
  assert.equal(
    days[0].fullPerPortion,
    1_050 + Math.round(days[0].kitchenCost! / 240),
  );
  const menu = days[0].menus.find((item) => item.id === lain);
  assert.equal(menu?.produced, 40);
  assert.equal(menu?.materialPerPortion, null);
  assert.equal(menu?.fullPerPortion, null);
  assert.equal(days[0].kitchenCost, Math.round(3_000_000 / productionDays));
});

test("halaman laporan: biaya dapur hanya untuk owner", async () => {
  const open = async (userId: string) => {
    const jwt = await new SignJWT({ sub: userId, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    const response = await fetch(`${base}/produksi/laporan?from=${day1}&to=${day3}`, {
      redirect: "manual",
      headers: { Cookie: `cibom_session=${jwt}` },
    });
    return { status: response.status, text: await response.text() };
  };
  const ownerPage = await open(owner);
  assert.equal(ownerPage.status, 200);
  assert.match(ownerPage.text, /Biaya dapur sehari/);
  assert.match(ownerPage.text, /210\.000/);
  const adminPage = await open(admin);
  assert.match(adminPage.text, /210\.000/);
  assert.doesNotMatch(adminPage.text, /Biaya dapur sehari/);
  // Staff dapur tidak boleh melihat modal sama sekali.
  assert.doesNotMatch((await open(cook)).text, /210\.000/);
});
