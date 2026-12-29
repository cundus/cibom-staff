// Requires a local database and a running server:
// node --env-file=.env --import tsx --test tests/handovers.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, beforeEach } from "node:test";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { clearHandovers } from "./handover-fixture";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const [unit, branch, product, batch, ani, budi, dapur, dapur2, admin] =
  Array.from({ length: 9 }, () => randomUUID());
const people = [ani, budi, dapur, dapur2, admin];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Result = { status: number; body: any };

async function cookie(userId: string) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}
async function post(userId: string, path: string, json: unknown = {}): Promise<Result> {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: await cookie(userId) },
    body: JSON.stringify(json),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}
async function page(userId: string, path: string) {
  const response = await fetch(`${base}${path}`, {
    headers: { Cookie: await cookie(userId) },
    redirect: "manual",
  });
  return { status: response.status, html: await response.text() };
}
const one = async (sql: string, params: unknown[] = []) =>
  (await pool.query(sql, params)).rows[0];
const row = (id: string) => one("SELECT * FROM stock_handovers WHERE id=$1", [id]);
const kitchen = async () =>
  (await one("SELECT qty_remaining FROM production_batches WHERE id=$1", [batch]))
    .qty_remaining as number;
const items = (qty: number) => [{ productId: product, qty }];
const write = (userId: string, qty: number, recipientId?: string) =>
  post(userId, "/api/handovers", { branchId: branch, items: items(qty), recipientId });
const act = (userId: string, id: string, action: string, json: unknown = {}) =>
  post(userId, `/api/handovers/${id}/${action}`, json);
async function created(userId: string, qty: number, recipientId?: string) {
  const result = await write(userId, qty, recipientId);
  assert.equal(result.status, 201, JSON.stringify(result.body));
  return result.body.handoverId as string;
}

async function clear() {
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [people]);
  await clearHandovers(pool, [branch]);
  await pool.query("DELETE FROM shifts WHERE branch_id=$1", [branch]);
  await pool.query("UPDATE production_batches SET qty_remaining=100 WHERE id=$1", [batch]);
}

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  await pool.query("INSERT INTO business_units (id, code, name) VALUES ($1, $2, $2)", [unit, `ZZ-${unit}`]);
  for (const [id, name, role] of [
    [ani, "ZZ Ani", "STAFF_PENJUALAN"],
    [budi, "ZZ Budi", "STAFF_PENJUALAN"],
    [dapur, "ZZ Dapur", "STAFF_PRODUKSI"],
    [dapur2, "ZZ Dapur Dua", "STAFF_PRODUKSI"],
    [admin, "ZZ Admin", "ADMIN"],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)",
      [id, name, role],
    );
  }
  await pool.query("INSERT INTO branches (id, name, business_unit_id) VALUES ($1::uuid, $2, $3)", [branch, `ZZ ${branch}`, unit]);
  await pool.query("INSERT INTO products (id, name, category, sell_price, hpp, business_unit_id) VALUES ($1::uuid, $2, 'Snack', 5000, 2345, $3)", [product, `ZZ ${product}`, unit]);
  await pool.query(
    "INSERT INTO production_batches (id, batch_code, product_id, production_date, qty_produced, qty_remaining) VALUES ($1::uuid, $1::text, $2, now(), 100, 100)",
    [batch, product],
  );
});
beforeEach(clear);
after(async () => {
  await clear();
  await pool.query("DELETE FROM production_batches WHERE id=$1", [batch]);
  await pool.query("DELETE FROM products WHERE id=$1", [product]);
  await pool.query("DELETE FROM branches WHERE id=$1", [branch]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [people]);
  await pool.query("DELETE FROM business_units WHERE id=$1", [unit]);
  await pool.end();
});

test("staff menulis, dapur menyetujui: stok dapur baru berkurang saat disetujui", async () => {
  const id = await created(ani, 30);
  assert.equal(await kitchen(), 100);
  assert.equal((await write(ani, 10)).status, 409, "satu catatan menunggu per staff");
  assert.equal((await act(ani, id, "confirm", { version: 1 })).status, 403, "penulis tidak boleh menyetujui");
  assert.equal((await act(budi, id, "confirm", { version: 1 })).status, 403, "staff lain");

  // Dua orang dapur menekan bersamaan: stok hanya terpotong sekali.
  const both = await Promise.all([
    act(dapur, id, "confirm", { version: 1 }),
    act(dapur2, id, "confirm", { version: 1 }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await kitchen(), 70);

  const { allocation_id: allocationId } = await row(id);
  assert.equal((await act(ani, id, "revise", { version: 1, branchId: branch, items: items(5) })).status, 409, "angka terkunci");
  assert.equal((await act(ani, id, "cancel")).status, 403);
  assert.equal((await post(budi, "/api/shifts", { allocationId })).status, 403);
  const opened = await post(ani, "/api/shifts", { allocationId });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const stock = await one("SELECT opening_stock FROM shift_stock WHERE shift_id=$1", [opened.body.shiftId]);
  assert.equal(stock.opening_stock, 30);
  assert.equal(await kitchen(), 70);
  assert.equal((await act(dapur, id, "cancel")).status, 409, "sudah dipakai jualan");
  assert.doesNotMatch((await page(admin, `/shifts/${opened.body.shiftId}`)).html, /Belum dicek dapur/);
});

test("dapur menulis, staff mengubah: harus disetujui ulang dengan angka terbaru", async () => {
  assert.equal((await write(dapur, 20)).status, 400, "dapur wajib memilih penerima");
  assert.equal((await write(ani, 20, budi)).status, 403, "staff hanya untuk dirinya");
  assert.equal((await write(dapur, 20, dapur2)).status, 400, "penerima harus staff penjualan");
  const id = await created(dapur, 20, ani);
  assert.equal((await act(dapur2, id, "confirm", { version: 1 })).status, 403, "bukan pihak penerima");
  assert.equal((await post(ani, "/api/shifts", { handoverId: id })).status, 409, "staff belum menyetujui");

  assert.equal((await act(ani, id, "revise", { version: 1, branchId: branch, items: items(18) })).status, 200);
  assert.equal((await act(dapur, id, "confirm", { version: 1 })).status, 409, "angka lama");
  assert.equal((await act(dapur, id, "confirm", { version: 2 })).status, 200);
  assert.equal(await kitchen(), 82);

  // Batal sebelum dipakai: stok kembali.
  assert.equal((await act(dapur, id, "cancel")).status, 200);
  assert.equal(await kitchen(), 100);
});

test("admin menyetujui dari jauh dan staff menyetujui tulisan dapur", async () => {
  const first = await created(dapur, 10, ani);
  assert.equal((await act(admin, first, "confirm", { version: 1 })).status, 200);
  const second = await write(ani, 10);
  assert.equal(second.status, 409, "paket siap tidak dicatat dua kali");
  assert.equal((await act(admin, first, "cancel")).status, 200);
  const third = await created(dapur, 10, ani);
  assert.equal((await act(ani, third, "confirm", { version: 1 })).status, 200);
  assert.equal(await kitchen(), 90);
});

test("dapur tidak menjawab: shift tetap bisa dibuka dan ditandai", async () => {
  // Paket milik staff lain di cabang yang sama tidak boleh menghalangi.
  const unused = await created(dapur, 5, budi);
  assert.equal((await act(budi, unused, "confirm", { version: 1 })).status, 200);
  const id = await created(ani, 40);
  assert.equal((await post(budi, "/api/shifts", { handoverId: id })).status, 403);

  // Buka shift dan persetujuan berebut: stok tetap terpotong sekali.
  const opened = await post(ani, "/api/shifts", { handoverId: id });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  assert.equal(await kitchen(), 55);
  assert.equal((await row(id)).status, "PENDING");
  const path = `/shifts/${opened.body.shiftId}`;
  assert.match((await page(admin, path)).html, /Belum dicek dapur/);

  assert.equal((await act(ani, id, "dispute", { note: "coba-coba" })).status, 403);
  assert.equal((await act(dapur, id, "dispute", { note: "Cuma 38 pcs" })).status, 200);
  assert.match((await page(admin, "/produksi/serah-terima")).html, /Cuma 38 pcs/);
  assert.equal((await act(admin, id, "confirm", { version: 1 })).status, 200);
  assert.equal(await kitchen(), 55, "persetujuan susulan tidak memotong lagi");
  assert.doesNotMatch((await page(admin, path)).html, /Belum dicek dapur/);
});

test("buka shift dan persetujuan bersamaan memotong stok sekali", async () => {
  const id = await created(ani, 25);
  const [confirmed, opened] = await Promise.all([
    act(dapur, id, "confirm", { version: 1 }),
    post(ani, "/api/shifts", { handoverId: id }),
  ]);
  assert.equal(confirmed.status, 200);
  assert.ok([201, 409].includes(opened.status));
  assert.equal(await kitchen(), 75);
});

test("halaman: dapur tanpa akses setoran, HPP tidak bocor, tombol manual hilang", async () => {
  const empty = await page(ani, "/shift/open");
  assert.equal(empty.status, 200);
  assert.match(empty.html, /Kirim ke dapur/);
  assert.doesNotMatch(empty.html, /[Bb]uka shift manual/);

  await created(ani, 12);
  assert.match((await page(ani, "/shift/open")).html, /Menunggu dapur mengecek/);
  const board = await page(dapur, "/produksi/serah-terima");
  assert.equal(board.status, 200);
  assert.match(board.html, /Perlu dicek/);
  assert.doesNotMatch(board.html, /2345/, "HPP tidak boleh terkirim");
  // Pengalihan dikirim di dalam halaman karena ada layar "memuat".
  for (const [userId, path] of [
    [ani, "/produksi/serah-terima"],
    [dapur, "/admin/persetujuan/setoran"],
    [dapur, "/admin/alokasi-stok"],
  ]) {
    const { status, html } = await page(userId, path);
    assert.ok(status === 307 || /NEXT_REDIRECT/.test(html), path);
  }
});
