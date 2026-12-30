// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/shared-shift.test.ts
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { shiftActivityKey } from "../src/lib/shift-cash";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const unitId = randomUUID();
const branchId = randomUUID();
const otherBranchId = randomUUID();
const productId = randomUUID();
const categoryId = randomUUID();
const ani = randomUUID();
const budi = randomUUID();
const luar = randomUUID();
const admin = randomUUID();
const people = [ani, budi, luar, admin];
const STOCK = 10;
const PRICE = 5_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Result = { status: number; body: any };

async function call(
  userId: string,
  method: string,
  path: string,
  json?: unknown,
): Promise<Result> {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      Cookie: `cibom_session=${jwt}`,
    },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

async function page(userId: string, path: string) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    headers: { Cookie: `cibom_session=${jwt}` },
    redirect: "manual",
  });
  return { status: response.status, html: await response.text() };
}

const one = async (sql: string, params: unknown[] = []) =>
  (await pool.query(sql, params)).rows[0];

const open = async (userId: string, branch = branchId, qty = STOCK) =>
  call(userId, "POST", "/api/shifts", {
    handoverId: await seedHandover(pool, {
      staffId: userId,
      branchId: branch,
      items: [{ productId, qty }],
    }),
  });
const join = (userId: string, shiftId: string) =>
  call(userId, "POST", `/api/shifts/${shiftId}/join`);
const leave = (userId: string, shiftId: string) =>
  call(userId, "POST", `/api/shifts/${shiftId}/leave`);

async function stockId(shiftId: string) {
  return (await one("SELECT id FROM shift_stock WHERE shift_id=$1", [shiftId]))
    .id as string;
}
async function sell(userId: string, shiftId: string, quantity = 1) {
  return call(userId, "POST", `/api/shifts/${shiftId}/transactions`, {
    paymentMethod: "CASH",
    cashReceived: PRICE * quantity,
    items: [{ shiftStockId: await stockId(shiftId), quantity }],
  });
}
const spend = (userId: string, shiftId: string, amount = 2_000) =>
  call(userId, "POST", `/api/shifts/${shiftId}/expenses`, {
    categoryId,
    description: "Beli es ZZ",
    amount,
  });
async function close(
  userId: string,
  shiftId: string,
  extra: Record<string, unknown> = {},
) {
  const { remaining } = await one(
    "SELECT opening_stock + restocked_qty - sold_qty AS remaining FROM shift_stock WHERE shift_id=$1",
    [shiftId],
  );
  return call(userId, "POST", `/api/shifts/${shiftId}/close`, {
    closingCash: 0,
    stockCounts: [
      { shiftStockId: await stockId(shiftId), physicalStock: remaining, wasteQty: 0 },
    ],
    ...extra,
  });
}
const reopen = (shiftId: string) =>
  call(admin, "PATCH", `/api/admin/shifts/${shiftId}/reopen`, {
    reason: "Koreksi hitungan uang fisik",
  });
const allow = (ids: string[], branch = branchId, name = "ZZ Berdua") =>
  call(admin, "PATCH", `/api/admin/branches/${branch}`, {
    name: `${name} ${branch}`.slice(0, 60),
    businessUnitId: unitId,
    isActive: true,
    joinStaffIds: ids,
  });

/** Shift yang dibuka Ani dan diikuti Budi. */
async function openTogether() {
  const opened = await open(ani);
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const shiftId = opened.body.shiftId as string;
  const joined = await join(budi, shiftId);
  assert.equal(joined.status, 200, JSON.stringify(joined.body));
  return shiftId;
}

async function clearShifts() {
  const own = "(SELECT id FROM shifts WHERE branch_id = ANY($1::uuid[]))";
  const branches = [[branchId, otherBranchId]];
  await pool.query(`DELETE FROM transaction_items WHERE transaction_id IN (SELECT id FROM transactions WHERE shift_id IN ${own})`, branches);
  await pool.query(`DELETE FROM transactions WHERE shift_id IN ${own}`, branches);
  await pool.query(`DELETE FROM shift_expenses WHERE shift_id IN ${own}`, branches);
  await pool.query(`DELETE FROM restock_requests WHERE shift_id IN ${own}`, branches);
  await clearHandovers(pool, [branchId, otherBranchId]);
  await pool.query("DELETE FROM stock_allocation_items WHERE allocation_id IN (SELECT id FROM stock_allocations WHERE branch_id = ANY($1::uuid[]))", branches);
  await pool.query("DELETE FROM stock_allocations WHERE branch_id = ANY($1::uuid[])", branches);
  await pool.query("DELETE FROM shifts WHERE branch_id = ANY($1::uuid[])", branches);
  await pool.query("DELETE FROM production_batches WHERE product_id = $1", [productId]);
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [people]);
}

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  await pool.query("INSERT INTO business_units (id, code, name) VALUES ($1, $2, $2)", [unitId, `ZZ-${unitId}`]);
  for (const [id, name, role] of [
    [ani, "ZZ Ani", "STAFF_PENJUALAN"],
    [budi, "ZZ Budi", "STAFF_PENJUALAN"],
    [luar, "ZZ Luar", "STAFF_PENJUALAN"],
    [admin, "ZZ Admin", "ADMIN"],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)",
      [id, name, role],
    );
  }
  for (const id of [branchId, otherBranchId]) {
    await pool.query("INSERT INTO branches (id, name, business_unit_id) VALUES ($1::uuid, $2, $3)", [id, `ZZ ${id}`, unitId]);
  }
  await pool.query("INSERT INTO products (id, name, category, sell_price, business_unit_id) VALUES ($1::uuid, $2, 'Snack', $3, $4)", [productId, `ZZ ${productId}`, PRICE, unitId]);
  await pool.query("INSERT INTO expense_categories (id, name) VALUES ($1::uuid, $2)", [categoryId, `ZZ ${categoryId}`]);
});

beforeEach(async () => {
  await clearShifts();
  assert.equal((await allow([ani, budi])).status, 200);
  assert.equal((await allow([ani, budi], otherBranchId, "ZZ Lain")).status, 200);
});

after(async () => {
  await clearShifts();
  await pool.query("DELETE FROM expense_categories WHERE id=$1", [categoryId]);
  await pool.query("DELETE FROM products WHERE id=$1", [productId]);
  await pool.query("DELETE FROM branches WHERE id = ANY($1::uuid[])", [[branchId, otherBranchId]]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [people]);
  await pool.query("DELETE FROM business_units WHERE id=$1", [unitId]);
  await pool.end();
});

test("dua orang jualan bersamaan: stok tidak minus dan penjual tercatat", async () => {
  const shiftId = await openTogether();
  const results = await Promise.all(
    Array.from({ length: 16 }, (_, index) =>
      sell(index % 2 === 0 ? ani : budi, shiftId),
    ),
  );
  assert.equal(results.filter((r) => r.status === 201).length, STOCK);
  assert.equal(results.filter((r) => r.status === 409).length, 16 - STOCK);
  const stock = await one("SELECT opening_stock, sold_qty FROM shift_stock WHERE shift_id=$1", [shiftId]);
  assert.deepEqual(stock, { opening_stock: STOCK, sold_qty: STOCK });

  const sellers = await pool.query(
    "SELECT staff_id, sum(total)::int AS total FROM transactions WHERE shift_id=$1 GROUP BY 1",
    [shiftId],
  );
  const total = sellers.rows.reduce((sum, row) => sum + row.total, 0);
  assert.equal(total, STOCK * PRICE);
  assert.ok(sellers.rows.every((row) => [ani, budi].includes(row.staff_id)));
});

test("keduanya bisa catat pengeluaran, restock, koreksi bayar, dan lihat shift", async () => {
  const shiftId = await openTogether();
  const spent = await spend(budi, shiftId);
  assert.equal(spent.status, 201, JSON.stringify(spent.body));
  assert.equal(spent.body.expense.createdByName, "ZZ Budi");
  assert.equal(
    (await one("SELECT created_by_id FROM shift_expenses WHERE shift_id=$1", [shiftId])).created_by_id,
    budi,
  );

  const request = await call(budi, "POST", `/api/shifts/${shiftId}/restock-requests`, {
    items: [{ productId, requestedQty: 5 }],
  });
  assert.equal(request.status, 201, JSON.stringify(request.body));
  const sent = await call(admin, "POST", `/api/admin/shifts/${shiftId}/restock`, {
    items: [{ productId, allocatedQty: 5 }],
  });
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  const { id: allocationId } = await one(
    "SELECT id FROM stock_allocations WHERE shift_id=$1 AND type='RESTOCK'",
    [shiftId],
  );
  const confirmPath = `/api/shifts/${shiftId}/restocks/${allocationId}/confirm`;
  assert.equal((await call(luar, "POST", confirmPath, {})).status, 403);
  const confirmed = await call(budi, "POST", confirmPath, {});
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(
    (await one("SELECT restocked_qty FROM shift_stock WHERE shift_id=$1", [shiftId])).restocked_qty,
    5,
  );

  // Budi mengoreksi transaksi Ani; nama pengoreksi tercatat.
  const sale = await sell(ani, shiftId);
  const changePath = `/api/shifts/${shiftId}/transactions/${sale.body.transaction.id}/payment-method`;
  const change = {
    targetMethod: "QRIS",
    reason: "Pembeli ternyata bayar QRIS",
    qrisReference: "ZZ123",
    qrisPhotoKey: `qris/2026-12/${randomUUID()}.jpg`,
  };
  assert.equal((await call(luar, "PATCH", changePath, change)).status, 403);
  const changed = await call(budi, "PATCH", changePath, change);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.deepEqual(
    await one("SELECT staff_id, payment_method_changed_by_id AS changer FROM transactions WHERE id=$1", [sale.body.transaction.id]),
    { staff_id: ani, changer: budi },
  );

  for (const userId of [ani, budi]) {
    const detail = await page(userId, `/shifts/${shiftId}`);
    assert.equal(detail.status, 200);
    assert.match(detail.html, /ZZ Ani/);
    assert.match(detail.html, /ZZ Budi/);
    assert.match(detail.html, /Penjualan per orang/);
    assert.equal((await page(userId, "/shift/pos")).status, 200);
  }
});

test("orang luar ditolak dan izin bergabung ditentukan admin", async () => {
  const opened = await open(ani);
  const shiftId = opened.body.shiftId;
  assert.equal((await join(luar, shiftId)).status, 403);
  assert.equal((await sell(luar, shiftId)).status, 409);
  assert.equal((await spend(luar, shiftId)).status, 409);
  assert.equal((await close(luar, shiftId)).status, 409);
  assert.equal((await one("SELECT count(*)::int AS n FROM transactions WHERE shift_id=$1", [shiftId])).n, 0);
  assert.doesNotMatch((await page(luar, `/shifts/${shiftId}`)).html, /Ringkasan shift<\/h1>/);

  // Budi yang diizinkan pun belum bisa jualan sebelum bergabung.
  assert.equal((await sell(budi, shiftId)).status, 409);
  assert.equal((await allow([])).status, 200);
  assert.equal((await join(budi, shiftId)).status, 403);
  assert.equal((await allow([budi])).status, 200);
  assert.equal((await join(budi, shiftId)).status, 200);
  assert.equal((await join(budi, shiftId)).status, 200, "kirim ulang aman");
  assert.equal((await sell(budi, shiftId)).status, 201);
});

test("cabang yang shift-nya berjalan tidak bisa dibuka lagi", async () => {
  const both = await Promise.all([open(ani), open(budi)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
  const again = await open(luar);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /sedang dijalankan/);
  assert.equal((await one("SELECT count(*)::int AS n FROM shifts WHERE branch_id=$1", [branchId])).n, 1);
});

test("satu orang tidak bisa ikut dua shift, termasuk saat berebut", async () => {
  const shiftId = await openTogether();
  assert.equal((await open(budi, otherBranchId)).status, 409, "anggota membuka shift lain");

  const other = await open(luar, otherBranchId);
  assert.equal(other.status, 201);
  assert.equal((await join(budi, other.body.shiftId)).status, 409, "anggota ikut shift kedua");
  assert.equal((await join(ani, other.body.shiftId)).status, 409, "pembuka ikut shift kedua");

  // Budi keluar lalu bergabung dan membuka shift pada saat yang sama.
  assert.equal((await leave(budi, shiftId)).status, 200);
  assert.equal((await close(luar, other.body.shiftId)).status, 200);
  const race = await Promise.all([join(budi, shiftId), open(budi, otherBranchId)]);
  assert.equal(race.filter((r) => r.status < 300).length, 1, JSON.stringify(race));
  assert.equal(
    (await one("SELECT count(*)::int AS n FROM shift_members WHERE staff_id=$1 AND is_active", [budi])).n,
    1,
  );
});

test("admin tidak bisa membuka kembali shift bila anggota atau cabangnya sibuk", async () => {
  const first = await openTogether();
  assert.equal((await sell(budi, first)).status, 201);
  assert.equal((await close(budi, first)).status, 200);

  const budiShift = await open(budi, otherBranchId);
  assert.equal(budiShift.status, 201);
  const blocked = await reopen(first);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /ZZ Budi/);
  assert.equal((await close(budi, budiShift.body.shiftId)).status, 200);

  const sameBranch = await open(luar);
  assert.equal(sameBranch.status, 201);
  assert.equal((await reopen(first)).status, 409, "cabang sedang dipakai");
  assert.equal((await close(luar, sameBranch.body.shiftId)).status, 200);

  assert.equal((await reopen(first)).status, 200);
  assert.equal((await one("SELECT closed_by_id FROM shifts WHERE id=$1", [first])).closed_by_id, null);
  assert.equal((await sell(budi, first)).status, 201, "anggota aktif lagi");
  assert.equal((await open(budi, otherBranchId)).status, 409);
});

test("tutup shift saat teman masih jualan: tidak ada penjualan yang hilang", async () => {
  const shiftId = await openTogether();
  const [closed, ...sales] = await Promise.all([
    close(budi, shiftId, { stockExcessConfirmed: true, notes: "Tes bersamaan" }),
    ...Array.from({ length: 8 }, () => sell(ani, shiftId)),
  ]);
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
  assert.ok(sales.every((r) => r.status === 201 || r.status === 409));
  const saved = sales.filter((r) => r.status === 201).length;
  const shift = await one(
    "SELECT status, closed_by_id, total_sales, total_transactions, expected_cash FROM shifts WHERE id=$1",
    [shiftId],
  );
  assert.deepEqual(shift, {
    status: "CLOSED",
    closed_by_id: budi,
    total_sales: saved * PRICE,
    total_transactions: saved,
    expected_cash: saved * PRICE,
  });
  const late = await sell(ani, shiftId);
  assert.equal(late.status, 409);
  assert.match(late.body.error, /belum tersimpan/);
  assert.equal((await close(ani, shiftId)).status, 409, "tidak bisa ditutup dua kali");
  assert.equal((await one("SELECT count(*)::int AS n FROM shift_members WHERE shift_id=$1 AND is_active", [shiftId])).n, 0);
});

test("catatan baru menahan penutupan sekali, lalu tetap bisa ditutup", async () => {
  const shiftId = await openTogether();
  const keyFor = (sold: number) =>
    shiftActivityKey(
      {
        totalTransactions: sold,
        totalCashSales: sold * PRICE,
        totalQrisSales: 0,
        totalExpenses: 0,
      },
      [{ restockedQty: 0, soldQty: sold }],
    );
  const before = keyFor(0);
  assert.equal((await sell(ani, shiftId)).status, 201);
  const held = await close(budi, shiftId, { activityKey: before });
  assert.equal(held.status, 409);
  assert.ok(held.body.fields.activityKey);
  assert.equal((await one("SELECT status FROM shifts WHERE id=$1", [shiftId])).status, "OPEN");
  const closed = await close(budi, shiftId, { activityKey: keyFor(1) });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
});

test("omzet dan kas tampil di kasir, tidak di layar tutup shift", async () => {
  const shiftId = await openTogether();
  assert.equal((await sell(ani, shiftId, 2)).status, 201);
  assert.equal((await sell(budi, shiftId, 3)).status, 201);
  assert.equal((await spend(budi, shiftId, 2_000)).status, 201);
  // Omzet 25.000, kas seharusnya 23.000.
  const secret = /\b(25|23)\.?000\b/;
  const paths = ["/riwayat", "/shift/close", `/shifts/${shiftId}`];
  for (const [path, view] of await Promise.all(
    paths.map(async (path) => [path, await page(ani, path)] as const),
  )) {
    assert.equal(view.status, 200, path);
    assert.doesNotMatch(view.html, secret, path);
  }
  const cashier = (await page(ani, "/shift/pos")).html;
  assert.match(cashier, /25\.000/, "omzet tampil di kasir");
  assert.match(cashier, /23\.000/, "kas berjalan tampil di kasir");
  const home = (await page(ani, "/dashboard")).html;
  assert.match(home, /25\.000/, "pendapatan shift tampil di beranda");
  assert.match(home, /23\.000/, "kas berjalan tampil di beranda");
  assert.match(home, />QRIS</, "QRIS tampil di beranda");
  assert.match((await page(admin, `/shifts/${shiftId}`)).html, /25\.000/, "admin tetap melihat");

  assert.equal((await close(ani, shiftId, { closingCash: 22_000 })).status, 200);
  const report = await page(ani, `/shift/selesai/${shiftId}`);
  assert.equal(report.status, 200);
  assert.match(report.html, /Uang kurang/);
  assert.match(report.html, /25\.000/, "total omzet");
  assert.match(report.html, /Penjualan QRIS/);
  assert.match(report.html, /23\.000/, "tunai yang harus ada");
  assert.match(report.html, /22\.000/, "tunai yang dihitung");
  assert.equal((await close(ani, shiftId, { closingCash: 23_000 })).status, 409, "tidak bisa diganti");
  assert.equal(
    (await one("SELECT closing_cash FROM shifts WHERE id=$1", [shiftId])).closing_cash,
    22_000,
  );
});

test("terima setoran massal hanya untuk yang pas", async () => {
  const bulk = (shiftId: string, actualSettlement: number) =>
    call(admin, "POST", "/api/admin/shifts/settlement/bulk", {
      items: [{ shiftId, actualSettlement }],
      note: "Selisih ZZ",
    });
  const shiftId = await openTogether();
  assert.equal((await sell(ani, shiftId, 2)).status, 201);
  assert.equal((await close(ani, shiftId, { closingCash: 9_000 })).status, 200);
  const held = await bulk(shiftId, 9_000);
  assert.equal(held.body.succeeded.length, 0, JSON.stringify(held.body));
  assert.match(held.body.failed[0].error, /ada selisih/);
  const exact = await bulk(shiftId, 10_000);
  assert.equal(exact.body.succeeded.length, 1, JSON.stringify(exact.body));
});

test("anggota bisa keluar, pembuka tidak; catatannya tetap ada", async () => {
  const shiftId = await openTogether();
  assert.equal((await leave(ani, shiftId)).status, 409);
  assert.equal((await leave(luar, shiftId)).status, 409);

  // Belum mencatat apa pun: dianggap salah gabung, namanya dilepas.
  assert.equal((await leave(budi, shiftId)).status, 200);
  assert.equal((await one("SELECT count(*)::int AS n FROM shift_members WHERE shift_id=$1", [shiftId])).n, 1);

  assert.equal((await join(budi, shiftId)).status, 200);
  assert.equal((await sell(budi, shiftId)).status, 201);
  assert.equal((await leave(budi, shiftId)).status, 200);
  assert.equal((await sell(budi, shiftId)).status, 409);
  assert.equal((await open(budi, otherBranchId)).status, 201, "bebas pindah cabang");
  assert.match((await page(budi, `/shifts/${shiftId}`)).html, /Ringkasan shift/);

  // Budi sibuk di cabang lain, tetapi sudah keluar, jadi tidak menghalangi.
  assert.equal((await close(ani, shiftId)).status, 200);
  assert.equal((await reopen(shiftId)).status, 200);
});

test("laporan: omzet per orang tidak dobel dan selisih kas bersama", async () => {
  const shiftId = await openTogether();
  assert.equal((await sell(ani, shiftId, 2)).status, 201);
  assert.equal((await sell(budi, shiftId, 3)).status, 201);
  assert.equal((await spend(budi, shiftId, 2_000)).status, 201);
  // Seharusnya 25.000 - 2.000 = 23.000; dihitung 13.000.
  assert.equal((await close(ani, shiftId, { closingCash: 13_000 })).status, 200);

  const { getStaffReport, getBranchReport } = await import("@/services/reports");
  const { getReportShiftStats, listReportShifts, listReportExpenses } = await import("@/queries/reports");
  const { getStaffList } = await import("@/queries/users");
  const { jakartaDateKey } = await import("@/lib/format");
  const today = jakartaDateKey();
  const filters = { fromKey: today, toKey: today, branchId };
  const table = { dir: "desc" as const, q: "", pageSize: 50, offset: 0 };

  const report = await getStaffReport(filters);
  const row = (id: string) => report.find((item) => item.staffId === id)!;
  assert.equal(report.length, 2);
  assert.equal(row(ani).totalSales, 2 * PRICE);
  assert.equal(row(budi).totalSales, 3 * PRICE);
  assert.equal(row(ani).averagePerShift, 2 * PRICE);
  assert.equal(row(budi).averagePerShift, 3 * PRICE);
  assert.equal(row(ani).totalExpenses, 0);
  assert.equal(row(budi).totalExpenses, 2_000);
  for (const id of [ani, budi]) {
    assert.equal(row(id).shiftCount, 1);
    assert.equal(row(id).cashDifference, -10_000);
    assert.equal(row(id).sharedCashDifference, -10_000);
  }
  assert.equal((await getReportShiftStats(filters)).cashVariance, -10_000);

  const [branch] = await getBranchReport(filters);
  assert.equal(branch.totalSales, 5 * PRICE);
  assert.equal(branch.shiftCount, 1);

  // Difilter per orang maupun dicari namanya, shift tetap satu baris.
  for (const staffId of [ani, budi, undefined]) {
    const list = await listReportShifts({ ...filters, staffId }, { ...table, sort: "staffName" });
    assert.equal(list.total, 1);
    assert.equal(list.rows[0].staffName, "ZZ Ani & ZZ Budi");
    assert.equal(list.rows[0].totalSales, 5 * PRICE);
  }
  assert.equal((await listReportShifts(filters, { ...table, q: "Budi", sort: "openedAt" })).total, 1);
  const expenses = await listReportExpenses(filters, { ...table, sort: "createdAt" });
  assert.equal(expenses.rows[0].staffName, "ZZ Budi");

  const staff = await getStaffList("OWNER");
  assert.equal(staff.find((item) => item.id === ani)!.totalSales, 2 * PRICE);
  assert.equal(staff.find((item) => item.id === budi)!.totalSales, 3 * PRICE);

  for (const path of ["staff", "shift", "kas", "pengeluaran", "transaksi", "cabang", "bulanan"]) {
    assert.equal((await page(admin, `/admin/laporan/${path}?branchId=${branchId}`)).status, 200, path);
  }
  for (const path of ["/admin/laporan", "/admin/persetujuan/setoran", "/admin/persetujuan/pengeluaran", "/admin/cabang", "/admin/staff", "/admin/shift-berjalan", "/admin/alokasi-stok", "/admin"]) {
    assert.equal((await page(admin, path)).status, 200, path);
  }
  const history = await page(budi, "/riwayat");
  assert.match(history.html, /ZZ Ani &amp; ZZ Budi/);
});

test("cabang satu orang berjalan seperti biasa", async () => {
  assert.equal((await allow([])).status, 200);
  const opened = await open(luar);
  const shiftId = opened.body.shiftId;
  assert.equal(opened.status, 201);
  assert.equal((await sell(luar, shiftId)).status, 201);
  assert.equal((await spend(luar, shiftId)).status, 201);
  const detail = await page(luar, `/shifts/${shiftId}`);
  assert.doesNotMatch(detail.html, /Penjualan per orang/);
  assert.equal((await close(luar, shiftId, { closingCash: 3_000 })).status, 200);
  assert.deepEqual(
    await one("SELECT staff_id, closed_by_id, cash_difference FROM shifts WHERE id=$1", [shiftId]),
    { staff_id: luar, closed_by_id: luar, cash_difference: 0 },
  );
  assert.equal((await open(luar)).status, 201, "bisa buka shift baru lagi");
});
