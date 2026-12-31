// Butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/outlet-requests.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { and, desc, eq, inArray } from "drizzle-orm";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { jakartaDateKey } from "../src/lib/format";
import {
  formatOutletQty,
  outletQtyText,
  outletUnit,
  parseOutletQty,
} from "../src/lib/inventory";
import { closeShiftSchema, forceCloseShiftSchema } from "../src/lib/validation";

const bumbu = {
  category: "SEASONING",
  purchaseUnit: "kg",
  usageUnit: "gram",
  conversionFactor: 1000,
};
const tusuk = {
  category: "PACKAGING",
  purchaseUnit: "pak",
  usageUnit: "pcs",
  conversionFactor: 448,
};

test("satuan kirim gerobak: bumbu per 100 gram, lainnya per satuan beli", () => {
  assert.deepEqual(outletUnit(bumbu), { label: "× 100 gram", factor: 100 });
  assert.deepEqual(outletUnit(tusuk), { label: "pak", factor: 448 });
  assert.equal(formatOutletQty(300, bumbu), "300 gram");
  assert.equal(formatOutletQty(896, tusuk), "2 pak");
  assert.equal(formatOutletQty(100, tusuk), "100 pcs");
  assert.equal(formatOutletQty(-896, tusuk), "-2 pak");
  assert.equal(formatOutletQty(-100, tusuk), "-100 pcs");
  assert.equal(outletQtyText(250, 100), "2,5");
  // Sisa yang tidak pas dalam pak dibulatkan ke bawah agar bisa disimpan.
  assert.equal(outletQtyText(500, 448), "1");
  assert.equal(parseOutletQty("2,5", 100), 250);
  assert.equal(parseOutletQty("0", 100), 0);
  assert.equal(parseOutletQty("", 100), null);
});

test("tutup paksa oleh admin tidak menerima permintaan barang", () => {
  const outletRequest = { products: [], materials: [] };
  assert.ok(
    closeShiftSchema.parse({ closingCash: 0, outletRequest }).outletRequest,
  );
  assert.ok(
    !("outletRequest" in
      forceCloseShiftSchema.parse({
        closingCash: 0,
        outletRequest,
        reason: "Staff tidak bisa dihubungi",
      })),
  );
});

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("permintaan gerobak dari tutup shift sampai barang diterima", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db, pool } = await import("../src/db");
  const s = await import("../src/db/schema");
  try {
    await db.select({ id: s.outletRequests.id }).from(s.outletRequests).limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }
  const service = await import("../src/services/outlet-requests");
  const { openShift, closeShift, reopenShift } = await import(
    "../src/services/shifts"
  );
  const { getProfitLossSummary, OUTLET_SUPPLY_LABEL } = await import(
    "../src/queries/finance"
  );
  const { getConsumablesReport } = await import(
    "../src/queries/inventory-reports"
  );
  const {
    hasSentOutletRequest,
    listIncomingOutletDeliveries,
    listRequestedProducts,
  } = await import(
    "../src/queries/outlet-requests"
  );

  const tag = `ZZ ${randomUUID().slice(0, 8)}`;
  const today = jakartaDateKey();
  const [admin, staff] = await db
    .insert(s.users)
    .values(
      (["ADMIN", "STAFF_PENJUALAN"] as const).map((role) => ({
        name: `${tag} ${role}`,
        username: `zz-${randomUUID().slice(0, 8)}`,
        passwordHash: "x",
        role,
      })),
    )
    .returning();
  const [unit] = await db
    .insert(s.businessUnits)
    .values({ code: tag, name: tag })
    .returning();
  const [branch, otherBranch] = await db
    .insert(s.branches)
    .values([
      { name: `${tag} A`, businessUnitId: unit.id },
      { name: `${tag} B`, businessUnitId: unit.id },
    ])
    .returning();
  const [product] = await db
    .insert(s.products)
    .values({ name: `${tag} cimol`, sellPrice: 6000, hpp: 2100 })
    .returning();
  const [balado, kresek, aci] = await db
    .insert(s.rawMaterials)
    .values([
      // Rp 50/gram.
      {
        name: `${tag} balado`,
        ...bumbu,
        category: "SEASONING" as const,
        usedIn: "OUTLET" as const,
        stockQty: 1000,
        avgUnitCostCents: 5000,
      },
      // Rp 100/pcs.
      {
        name: `${tag} tusuk`,
        ...tusuk,
        category: "PACKAGING" as const,
        usedIn: "BOTH" as const,
        stockQty: 896,
        avgUnitCostCents: 10_000,
      },
      { name: `${tag} aci`, ...bumbu, category: "MAIN" as const, stockQty: 1000 },
    ])
    .returning();

  const stock = async () => {
    const rows = await db
      .select({ id: s.rawMaterials.id, qty: s.rawMaterials.stockQty })
      .from(s.rawMaterials)
      .where(inArray(s.rawMaterials.id, [balado.id, kresek.id]));
    const byId = new Map(rows.map((row) => [row.id, row.qty]));
    return [byId.get(balado.id), byId.get(kresek.id)];
  };
  const latest = async () => {
    const [request] = await db
      .select()
      .from(s.outletRequests)
      .where(inArray(s.outletRequests.branchId, [branch.id, otherBranch.id]))
      .orderBy(desc(s.outletRequests.createdAt))
      .limit(1);
    const items = await db
      .select()
      .from(s.outletRequestItems)
      .where(eq(s.outletRequestItems.requestId, request.id));
    return { ...request, items };
  };
  type Full = Awaited<ReturnType<typeof latest>>;
  const itemOf = (request: Full, id: string) =>
    request.items.find(
      (item) => item.rawMaterialId === id || item.productId === id,
    )!;
  const send = (request: Full, qty: Record<string, number>) =>
    service.sendOutletRequest(
      request.id,
      {
        allocationDate: today,
        items: request.items.filter((item) => item.rawMaterialId).map((item) => ({
          itemId: item.id,
          sentQty: qty[(item.rawMaterialId ?? item.productId)!] ?? 0,
        })),
      },
      admin.id,
    );
  const received = (request: Full, qty: Record<string, number>) => ({
    requestId: request.id,
    items: Object.entries(qty).map(([id, receivedQty]) => ({
      itemId: itemOf(request, id).id,
      receivedQty,
    })),
  });
  const writeHandover = (branchId: string, qty = 10) =>
    seedHandover(pool, {
      staffId: staff.id,
      branchId,
      items: [{ productId: product.id, qty }],
    });
  const openManual = async (branchId = branch.id) =>
    openShift(staff.id, { handoverId: await writeHandover(branchId) });
  const ask = {
    products: [{ productId: product.id, requestedQty: 20 }],
    materials: [
      { rawMaterialId: balado.id, requestedQty: 300 },
      { rawMaterialId: kresek.id, requestedQty: 448 },
    ],
  };
  const supplies = async (branchId?: string) =>
    (
      await getProfitLossSummary({
        fromKey: today,
        toKey: today,
        businessUnitId: unit.id,
        branchId,
      })
    ).supplyExpenses;

  try {
    // "Tidak butuh barang" tercatat dan tidak masuk antrian.
    const firstShift = await openManual();
    await closeShift(firstShift, staff.id, {
      closingCash: 0,
      outletRequest: { products: [], materials: [] },
    });
    assert.equal((await latest()).status, "NOT_NEEDED");

    // Shift dibuka kembali lalu ditutup ulang: permintaan lama diganti.
    await reopenShift(firstShift, admin.id, { reason: "Salah hitung uang kas" });
    await assert.rejects(
      closeShift(firstShift, staff.id, {
        closingCash: 0,
        outletRequest: {
          products: [],
          materials: [{ rawMaterialId: aci.id, requestedQty: 100 }],
        },
      }),
      /bukan barang untuk gerobak/,
    );
    await closeShift(firstShift, staff.id, {
      closingCash: 0,
      outletRequest: ask,
    });
    const request = await latest();
    assert.equal(request.status, "PENDING");
    assert.equal(request.shiftId, firstShift);
    assert.ok(request.neededDate >= today);
    const statuses = await db
      .select({ status: s.outletRequests.status })
      .from(s.outletRequests)
      .where(eq(s.outletRequests.shiftId, firstShift));
    assert.deepEqual(statuses.map((row) => row.status).sort(), [
      "CANCELLED",
      "PENDING",
    ]);

    // Meminta belum mengubah stok maupun biaya.
    assert.deepEqual(await stock(), [1000, 896]);
    assert.equal(await supplies(), 0);

    const allocations = () =>
      db
        .select()
        .from(s.stockAllocations)
        // Hanya kiriman admin; serah terima staff juga menjadi alokasi.
        .where(
          and(
            eq(s.stockAllocations.branchId, branch.id),
            eq(s.stockAllocations.createdById, admin.id),
          ),
        );
    assert.equal((await allocations()).length, 0);
    await assert.rejects(send(request, {}), /Semua jumlahnya 0/);

    // Dua admin mengirim bersamaan: hanya satu yang berhasil.
    const quantities = {
      [balado.id]: 300,
      [kresek.id]: 448,
    };
    const results = await Promise.allSettled([
      send(request, quantities),
      send(request, quantities),
    ]);
    assert.equal(results.filter((row) => row.status === "fulfilled").length, 1);
    assert.deepEqual(await stock(), [700, 448]);
    assert.equal(await hasSentOutletRequest(firstShift), true);
    assert.equal((await allocations()).length, 0, "dagangan tidak ikut dikirim");

    // Biaya masuk ke cabang penerima: 300 × Rp50 + 448 × Rp100.
    assert.equal(await supplies(branch.id), 59_800);
    assert.equal(await supplies(otherBranch.id), 0);
    assert.equal(await supplies(), 59_800);
    const report = await getConsumablesReport({
      fromKey: today,
      toKey: today,
      businessUnitId: unit.id,
    });
    assert.equal(report.totalConsumablesCost, 59_800);
    const usage = report.groups[0].rows;
    const receiver = usage.find((row) => row.branchId === branch.id)!;
    assert.equal(receiver.cost, 59_800);
    assert.deepEqual(
      receiver.items.map((item) => item.amount),
      [44_800, 15_000],
    );
    assert.equal(
      usage.find((row) => row.branchId === otherBranch.id)!.status,
      "NO_DELIVERY",
    );

    // Batal kirim mengembalikan stok, biaya, dan paket dagangan.
    await service.voidOutletRequest(request.id, "Salah jumlah kirim", admin.id);
    assert.deepEqual(await stock(), [1000, 896]);
    assert.equal(await supplies(), 0);

    // Stok tercatat kurang tidak menghalangi kiriman; saldonya menjadi minus.
    await service.createOutletRequest(
      {
        branchId: branch.id,
        products: [],
        materials: [{ rawMaterialId: balado.id, requestedQty: 1100 }],
      },
      admin.id,
    );
    const overStock = await latest();
    await send(overStock, { [balado.id]: 1100 });
    assert.deepEqual(await stock(), [-100, 896]);
    assert.equal(await supplies(), 55_000);
    await service.voidOutletRequest(
      overStock.id,
      "Salah jumlah kirim",
      admin.id,
    );
    assert.deepEqual(await stock(), [1000, 896]);
    assert.equal(await supplies(), 0);

    // Admin membuat permintaan sendiri, lalu staff menerima saat buka shift.
    await service.createOutletRequest({ branchId: branch.id, ...ask }, admin.id);
    const second = await latest();
    await send(second, quantities);
    const [incoming] = await listIncomingOutletDeliveries(branch.id);
    assert.equal(incoming.id, second.id);
    assert.equal(incoming.items.length, 2, "dagangan dicek lewat serah terima");

    // Kiriman cabang ini tidak bisa diterima dari cabang lain.
    const short = received(second, { [balado.id]: 200, [kresek.id]: 448 });
    await assert.rejects(
      openShift(staff.id, {
        handoverId: await writeHandover(otherBranch.id),
        deliveries: [short],
      }),
      /cabang lain/,
    );
    const secondShift = await openShift(staff.id, {
      handoverId: await writeHandover(branch.id),
      deliveries: [short],
    });
    const [shiftStock] = await db
      .select()
      .from(s.shiftStock)
      .where(eq(s.shiftStock.shiftId, secondShift));
    assert.equal(shiftStock.openingStock, 10);
    assert.equal((await latest()).status, "DISCREPANCY");
    assert.deepEqual(await stock(), [700, 448], "selisih menunggu keputusan");
    await assert.rejects(
      service.voidOutletRequest(second.id, "Salah jumlah kirim", admin.id),
      /sudah diproses/,
    );

    // Hitungan staff benar: 100 gram kembali ke gudang dan biayanya berkurang.
    await service.resolveOutletDiscrepancy(
      second.id,
      { decision: "FOLLOW_STAFF" },
      admin.id,
    );
    assert.equal((await latest()).status, "RECEIVED");
    assert.deepEqual(await stock(), [800, 448]);
    assert.equal(await supplies(branch.id), 54_800);

    // Barang menyusul setelah shift dibuka; hilang di jalan tetap jadi biaya.
    await service.createOutletRequest(
      {
        branchId: branch.id,
        products: [],
        materials: [{ rawMaterialId: balado.id, requestedQty: 100 }],
      },
      admin.id,
    );
    const third = await latest();
    await send(third, { [balado.id]: 100 });
    await service.receiveOutletDelivery(
      received(third, { [balado.id]: 0 }),
      staff.id,
    );
    await service.resolveOutletDiscrepancy(
      third.id,
      { decision: "KEEP_SENT" },
      admin.id,
    );
    assert.deepEqual(await stock(), [700, 448]);
    assert.equal(await supplies(branch.id), 59_800);

    // Permintaan khusus dagangan disiapkan dapur, selesai saat cabang buka shift.
    await closeShift(secondShift, staff.id, {
      closingCash: 0,
      outletRequest: { products: ask.products, materials: [] },
    });
    const fourth = await latest();
    await assert.rejects(send(fourth, {}), /hanya berisi dagangan/);
    const wanted = async () =>
      (await listRequestedProducts()).filter((row) => row.id === fourth.id);
    assert.equal((await wanted())[0].items[0].qty, 20);
    assert.equal((await wanted())[0].requestedByName, staff.name);
    const lastHandover = await writeHandover(branch.id, 5);
    assert.equal((await wanted()).length, 0, "hilang setelah dicatat dapur");
    // Permintaan dari tutup shift berlaku untuk hari jualan berikutnya.
    await db
      .update(s.outletRequests)
      .set({ neededDate: today })
      .where(eq(s.outletRequests.id, fourth.id));
    const lastShift = await openShift(staff.id, { handoverId: lastHandover });
    assert.equal((await latest()).status, "RECEIVED");

    // Barang fisik memang lebih: perlu konfirmasi dan alasan, lalu bisa tutup.
    const [lastStock] = await db
      .select()
      .from(s.shiftStock)
      .where(eq(s.shiftStock.shiftId, lastShift));
    const excess = {
      closingCash: 0,
      stockCounts: [
        { shiftStockId: lastStock.id, physicalStock: 6, wasteQty: 0 },
      ],
    };
    await assert.rejects(
      closeShift(lastShift, staff.id, excess),
      /lebih dari sisa 5 pcs/,
    );
    await assert.rejects(
      closeShift(lastShift, staff.id, {
        ...excess,
        stockExcessConfirmed: true,
      }),
      /menjelaskan barang yang lebih/,
    );
    await closeShift(lastShift, staff.id, {
      ...excess,
      stockExcessConfirmed: true,
      notes: "Kiriman lebih 1 pcs",
    });
    const [closedStock] = await db
      .select()
      .from(s.shiftStock)
      .where(eq(s.shiftStock.id, lastStock.id));
    assert.equal(closedStock.physicalStock, 6);

    const summary = await getProfitLossSummary({
      fromKey: today,
      toKey: today,
      branchId: branch.id,
    });
    assert.deepEqual(summary.expenseCategories, [
      { categoryName: OUTLET_SUPPLY_LABEL, amount: 59_800, source: "GENERAL" },
    ]);

    // Kartu stok cocok dengan saldo akhir.
    const movements = await db
      .select()
      .from(s.rawMaterialMovements)
      .where(eq(s.rawMaterialMovements.rawMaterialId, balado.id));
    assert.equal(
      1000 + movements.reduce((sum, row) => sum + row.qtyDelta, 0),
      700,
    );
  } finally {
    const branchIds = [branch.id, otherBranch.id];
    const materialIds = [balado.id, kresek.id, aci.id];
    await db
      .delete(s.outletRequests)
      .where(inArray(s.outletRequests.branchId, branchIds));
    await clearHandovers(pool, branchIds);
    await db
      .delete(s.stockAllocations)
      .where(inArray(s.stockAllocations.branchId, branchIds));
    await db
      .delete(s.rawMaterialMovements)
      .where(inArray(s.rawMaterialMovements.rawMaterialId, materialIds));
    await db.delete(s.shifts).where(inArray(s.shifts.branchId, branchIds));
    await db.delete(s.products).where(eq(s.products.id, product.id));
    await db
      .delete(s.rawMaterials)
      .where(inArray(s.rawMaterials.id, materialIds));
    await db.delete(s.branches).where(inArray(s.branches.id, branchIds));
    await db.delete(s.businessUnits).where(eq(s.businessUnits.id, unit.id));
    await db
      .delete(s.auditLogs)
      .where(inArray(s.auditLogs.actorId, [admin.id, staff.id]));
    await db.delete(s.users).where(inArray(s.users.id, [admin.id, staff.id]));
  }
});
