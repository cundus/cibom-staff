// Requires a local database and server with CRON_SECRET set:
// node --env-file=.env --import tsx --test tests/nightly-check.test.ts
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import {
  autoCloseBefore,
  autoCloseTime,
  jakartaMidnight,
  lastAutoClose,
  nextJakartaMidnight,
} from "../src/lib/jakarta-midnight";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const secret = process.env.CRON_SECRET ?? "";
const [unitId, branchId, ani, admin] = Array.from({ length: 4 }, () => randomUUID());
const HOUR = 3_600_000;
/** Awal hari jualan yang sekarang; shift sebelum ini sudah harus tertutup. */
const midnight = autoCloseBefore(new Date());
const yesterdayNoon = new Date(midnight.getTime() - 12 * HOUR);

async function send(userId: string, method: string, path: string, body?: unknown) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: "manual",
    headers: {
      Cookie: `cibom_session=${jwt}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const html = (await response.text()).replaceAll("<!-- -->", "");
  return { status: response.status, html };
}

const cron = (auth = `Bearer ${secret}`) =>
  fetch(`${base}/api/cron/nightly`, { headers: { Authorization: auth } });

const one = async (sql: string, params: unknown[] = []) =>
  (await pool.query(sql, params)).rows[0];
const shiftRow = (id: string) => one("SELECT * FROM shifts WHERE id=$1", [id]);

/** Shift dengan 10 barang, 2 terjual tunai Rp10.000. */
async function seedShift(openedAt: Date, saleAt = new Date(openedAt.getTime() + HOUR)) {
  const shiftId = randomUUID();
  await pool.query(
    "INSERT INTO shifts (id, staff_id, branch_id, opening_cash, opened_at) VALUES ($1,$2,$3,0,$4)",
    [shiftId, ani, branchId, openedAt],
  );
  const stock = await one(
    "INSERT INTO shift_stock (shift_id, product_name, category, unit_price, opening_stock, sold_qty) VALUES ($1,'ZZ Produk','Snack',5000,10,2) RETURNING id",
    [shiftId],
  );
  await pool.query(
    `INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received, change_amount, created_at)
     VALUES ($1,$2,$3,$4,'CASH',10000,10000,0,$5)`,
    [shiftId, ani, branchId, `ZZ-${shiftId}`.slice(0, 30), saleAt],
  );
  return { shiftId, stockId: stock.id as string };
}

async function clearShifts() {
  await pool.query("DELETE FROM audit_logs WHERE entity_id IN (SELECT id::text FROM shifts WHERE branch_id=$1)", [branchId]);
  await pool.query("DELETE FROM transactions WHERE branch_id=$1", [branchId]);
  await pool.query("DELETE FROM shifts WHERE branch_id=$1", [branchId]);
}

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  assert.ok(secret, "CRON_SECRET wajib diisi untuk tes ini");
  await pool.query("INSERT INTO business_units (id, code, name) VALUES ($1, $2, $2)", [unitId, `ZZ-${unitId}`]);
  for (const [id, name, role] of [
    [ani, "ZZ Ani", "STAFF_PENJUALAN"],
    [admin, "ZZ Admin", "ADMIN"],
  ]) {
    await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)", [id, name, role]);
  }
  await pool.query("INSERT INTO branches (id, name, business_unit_id) VALUES ($1::uuid, $2, $3)", [branchId, `ZZ Malam ${branchId}`, unitId]);
});
beforeEach(clearShifts);
after(async () => {
  await clearShifts();
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [[ani, admin]]);
  await pool.query("DELETE FROM branches WHERE id=$1", [branchId]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[ani, admin]]);
  await pool.query("DELETE FROM business_units WHERE id=$1", [unitId]);
  await pool.end();
});

test("tengah malam dihitung menurut WIB", () => {
  const evening = new Date("2026-12-29T16:59:00Z"); // 23.59 WIB
  assert.equal(jakartaMidnight(evening).toISOString(), "2026-12-28T17:00:00.000Z");
  assert.equal(nextJakartaMidnight(evening).toISOString(), "2026-12-29T17:00:00.000Z");
  const early = new Date("2026-12-29T17:01:00Z"); // 00.01 WIB
  assert.equal(jakartaMidnight(early).toISOString(), "2026-12-29T17:00:00.000Z");
});

test("cabang yang masih jualan lewat tengah malam baru ditutup jam 02.00", () => {
  const opened = new Date("2026-12-29T13:30:00+07:00");
  const at = (clock: string) => new Date(`2026-12-30T${clock}:00+07:00`);
  assert.ok(opened >= autoCloseBefore(at("00:00")));
  assert.ok(opened >= autoCloseBefore(at("01:59")));
  assert.ok(opened < autoCloseBefore(at("02:00")));
  assert.equal(autoCloseTime(opened).getTime(), at("02:00").getTime());
  assert.equal(lastAutoClose(at("01:59")).getTime(), at("02:00").getTime() - 24 * HOUR);
  assert.equal(lastAutoClose(at("02:00")).getTime(), at("02:00").getTime());
  // Dibuka lewat tengah malam: tidak ikut tertutup beberapa menit kemudian.
  assert.ok(at("00:30") >= autoCloseBefore(at("02:00")));
});

test("penjadwal menolak tanpa kunci yang benar", async () => {
  const { shiftId } = await seedShift(yesterdayNoon);
  assert.equal((await cron("")).status, 401);
  assert.equal((await cron("Bearer salah")).status, 401);
  assert.equal((await shiftRow(shiftId)).status, "OPEN");
});

test("shift kemarin ditutup dengan uang dan barang belum diisi, lalu dilengkapi admin", async () => {
  const { shiftId, stockId } = await seedShift(yesterdayNoon);
  // Dipanggil bersamaan: hanya tercatat sekali.
  const runs = await Promise.all([cron(), cron()]);
  assert.deepEqual(runs.map((run) => run.status), [200, 200]);

  const closed = await shiftRow(shiftId);
  assert.equal(closed.status, "CLOSED");
  assert.equal(closed.settlement_status, "PENDING");
  assert.equal(closed.closed_at.toISOString(), lastAutoClose(new Date()).toISOString());
  assert.ok(closed.auto_closed_at);
  assert.equal(closed.closed_by_id, null);
  assert.equal(closed.closing_cash, null, "uang belum diisi, bukan 0");
  assert.equal(closed.cash_difference, null, "bukan kas kurang");
  assert.equal(closed.expected_cash, 10_000);
  assert.equal(closed.total_sales, 10_000);
  assert.equal((await one("SELECT physical_stock FROM shift_stock WHERE id=$1", [stockId])).physical_stock, null);
  const audits = (await pool.query("SELECT action, actor_id FROM audit_logs WHERE entity_id=$1", [shiftId])).rows;
  assert.deepEqual(audits, [{ action: "SHIFT_AUTO_CLOSE", actor_id: null }]);

  // Setoran belum bisa diverifikasi, dan staff belum melihat kas seharusnya.
  const verify = () =>
    send(admin, "PATCH", `/api/admin/shifts/${shiftId}/settlement`, { actualSettlement: 10_000 });
  const early = await verify();
  assert.equal(early.status, 409, early.html);
  const staffPage = await send(ani, "GET", `/shifts/${shiftId}`);
  assert.ok(staffPage.html.includes("Shift lupa ditutup"));
  assert.ok(!staffPage.html.includes("Kas seharusnya"));
  assert.ok(!staffPage.html.includes("Kas kurang"));
  const adminPage = await send(admin, "GET", `/shifts/${shiftId}`);
  assert.ok(adminPage.html.includes("Lengkapi shift"));
  const incomplete = await send(admin, "GET", "/admin/persetujuan/setoran?status=belum-lengkap");
  assert.ok(incomplete.html.includes(branchId));
  const pending = await send(admin, "GET", "/admin/persetujuan/setoran?q=" + branchId);
  assert.ok(!pending.html.includes(`/shifts/${shiftId}`));
  assert.ok((await send(admin, "GET", "/admin/tindak-lanjut")).html.includes("Shift lupa ditutup"));

  const complete = (userId: string, body: unknown) =>
    send(userId, "POST", `/api/admin/shifts/${shiftId}/complete`, body);
  const body = {
    closingCash: 9_000,
    stockCounts: [{ shiftStockId: stockId, physicalStock: 8, wasteQty: 0 }],
  };
  assert.equal((await complete(ani, body)).status, 403);
  assert.equal((await complete(admin, {})).status, 400);
  assert.equal((await complete(admin, body)).status, 200);
  assert.equal((await complete(admin, body)).status, 409, "hanya sekali");
  const done = await shiftRow(shiftId);
  assert.equal(done.closing_cash, 9_000);
  assert.equal(done.cash_difference, -1_000);
  assert.equal(done.completed_by_id, admin);
  assert.equal((await one("SELECT physical_stock FROM shift_stock WHERE id=$1", [stockId])).physical_stock, 8);
  const verified = await verify();
  assert.equal(verified.status, 200, verified.html);
});

test("shift hari ini dan shift yang baru dibuka kembali tidak ditutup", async () => {
  const today = await seedShift(new Date(Math.max(midnight.getTime(), Date.now() - 60_000)));
  assert.equal((await cron()).status, 200);
  assert.equal((await shiftRow(today.shiftId)).status, "OPEN");
  await clearShifts();

  const old = await seedShift(yesterdayNoon);
  await pool.query("UPDATE shifts SET reopened_at=now(), reopen_reason='Koreksi uang', reopen_count=1 WHERE id=$1", [old.shiftId]);
  assert.equal((await cron()).status, 200);
  assert.equal((await shiftRow(old.shiftId)).status, "OPEN");
});

test("jam tutup tidak lebih awal dari penjualan terakhir", async () => {
  const twoDaysAgo = new Date(yesterdayNoon.getTime() - 24 * HOUR);
  const lastSale = new Date(yesterdayNoon.getTime());
  const { shiftId } = await seedShift(twoDaysAgo, lastSale);
  await cron();
  assert.equal((await shiftRow(shiftId)).closed_at.toISOString(), lastSale.toISOString());
});

test("belum absen pulang diperiksa sekali per shift", async () => {
  const { shiftId } = await seedShift(yesterdayNoon);
  await pool.query(
    "INSERT INTO shift_attendances (shift_id, staff_id, kind, recorded_at, photo_issue, location_issue) VALUES ($1,$2,'IN',$3,'ZZ rusak','DENIED')",
    [shiftId, ani, yesterdayNoon],
  );
  await pool.query(
    "UPDATE shifts SET status='CLOSED', settlement_status='PENDING', closing_cash=10000, expected_cash=10000, cash_difference=0, closed_at=$2 WHERE id=$1",
    [shiftId, new Date(midnight.getTime() - 2 * HOUR)],
  );
  const first = await (await cron()).json();
  assert.ok(first.missingOut >= 1);
  assert.ok((await shiftRow(shiftId)).attendance_out_checked_at);
  assert.equal((await (await cron()).json()).missingOut, 0);
});
