// Requires a local database and a running server:
// node --env-file=.env --import tsx --test tests/schedules.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, before, beforeEach } from "node:test";
import { SignJWT } from "jose";
import { Pool } from "pg";
import { clearHandovers } from "./handover-fixture";
import { jakartaDateKey } from "../src/lib/format";
import { addDays } from "../src/lib/report-filters";
import { scheduleDateKey } from "../src/lib/schedule";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const [unit, blok, marga, product, erik, rehan, baru, dapur, admin] =
  Array.from({ length: 9 }, () => randomUUID());
const people = [erik, rehan, baru, dapur, admin];
const today = jakartaDateKey();
/** Hari jualan yang dipakai pencatatan barang (besok bila sudah malam). */
const day = scheduleDateKey();

async function send(userId: string, method: string, path: string, json?: unknown) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: "manual",
    headers: { Cookie: `cibom_session=${jwt}`, "Content-Type": "application/json" },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  const text = (await response.text()).replaceAll("<!-- -->", "");
  return { status: response.status, text };
}
const set = (json: Record<string, unknown>, by = admin) =>
  send(by, "POST", "/api/admin/schedules", { endDate: null, startDate: today, ...json });
async function ok(json: Record<string, unknown>) {
  const result = await set(json);
  assert.equal(result.status, 201, result.text);
  return JSON.parse(result.text).schedule.id as string;
}
async function effective(date: string) {
  const { listScheduleForDate } = await import("../src/queries/schedules");
  return new Map(
    (await listScheduleForDate(date)).map((row) => [row.personName, row]),
  );
}
const write = (by: string, json: Record<string, unknown>) =>
  send(by, "POST", "/api/handovers", {
    items: [{ productId: product, qty: 5 }],
    ...json,
  });

async function clear() {
  await pool.query("DELETE FROM branch_schedules WHERE created_by_id = ANY($1::uuid[])", [people]);
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [people]);
  await clearHandovers(pool, [blok, marga]);
  await pool.query("DELETE FROM shifts WHERE branch_id = ANY($1::uuid[])", [[blok, marga]]);
}

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  await pool.query("INSERT INTO business_units (id, code, name) VALUES ($1, $2, $2)", [unit, `ZZ-${unit}`]);
  for (const [id, name, role] of [
    [erik, "ZZ Erik", "STAFF_PENJUALAN"],
    [rehan, "ZZ Rehan", "STAFF_PENJUALAN"],
    [baru, "ZZ Baru", "STAFF_PENJUALAN"],
    [dapur, "ZZ Dapur", "STAFF_PRODUKSI"],
    [admin, "ZZ Admin", "ADMIN"],
  ]) {
    await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)", [id, name, role]);
  }
  await pool.query("INSERT INTO branches (id, name, business_unit_id) VALUES ($1::uuid, $2, $5), ($3::uuid, $4, $5)", [blok, `ZZ Blok ${blok}`, marga, `ZZ Marga ${marga}`, unit]);
  await pool.query("INSERT INTO products (id, name, sell_price, business_unit_id) VALUES ($1::uuid, $2, 5000, $3)", [product, `ZZ Cimol ${product}`, unit]);
  // Menyimpan lewat aplikasi membuang daftar cabang yang masih tersimpan.
  const refreshed = await send(admin, "PATCH", `/api/admin/branches/${blok}`, {
    name: `ZZ Blok ${blok}`,
    isActive: true,
  });
  assert.equal(refreshed.status, 200, refreshed.text);
});
beforeEach(clear);
after(async () => {
  await clear();
  await pool.query("DELETE FROM products WHERE id=$1", [product]);
  await pool.query("DELETE FROM branches WHERE id = ANY($1::uuid[])", [[blok, marga]]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [people]);
  await pool.query("DELETE FROM business_units WHERE id=$1", [unit]);
  await pool.end();
});

test("mulai jam 20.00 barang disiapkan untuk besok", () => {
  assert.equal(scheduleDateKey(new Date("2026-12-30T19:59:00+07:00")), "2026-12-30");
  assert.equal(scheduleDateKey(new Date("2026-12-30T20:00:00+07:00")), "2026-12-31");
  assert.equal(scheduleDateKey(new Date("2026-12-31T00:10:00+07:00")), "2026-12-31");
});

test("cabang tetap berlaku terus, perubahan sementara kembali sendiri", async () => {
  await ok({ staffId: erik, branchId: blok });
  await ok({ staffId: erik, branchId: null, startDate: addDays(today, 2), endDate: addDays(today, 3) });
  await ok({ staffId: rehan, branchId: blok, startDate: addDays(today, 2), endDate: addDays(today, 3) });
  await ok({ staffId: erik, branchId: marga, startDate: addDays(today, 30) });
  assert.equal((await effective(addDays(today, -1))).get("ZZ Erik"), undefined);
  assert.equal((await effective(addDays(today, 1))).get("ZZ Erik")?.branchId, blok);
  const off = await effective(addDays(today, 3));
  assert.equal(off.get("ZZ Erik")?.branchId, null);
  assert.equal(off.get("ZZ Rehan")?.branchId, blok);
  const back = await effective(addDays(today, 4));
  assert.equal(back.get("ZZ Erik")?.branchId, blok);
  assert.equal(back.get("ZZ Rehan"), undefined);
  assert.equal((await effective(addDays(today, 40))).get("ZZ Erik")?.branchId, marga);
  // Diatur ulang di tanggal sama: diganti, bukan ditumpuk.
  await ok({ staffId: erik, branchId: marga });
  const { rows } = await pool.query("SELECT 1 FROM branch_schedules WHERE staff_id=$1 AND start_date=$2", [erik, today]);
  assert.equal(rows.length, 1);
});

test("nama yang diketik bisa dijadwalkan lalu ditautkan ke akun", async () => {
  await ok({ personName: "ZZ  Zian", branchId: blok });
  await ok({ personName: "zz zian", branchId: marga, startDate: addDays(today, 1), endDate: addDays(today, 1) });
  assert.equal((await effective(today)).get("ZZ Zian")?.staffId, null);
  assert.equal((await effective(addDays(today, 1))).get("zz zian")?.branchId, marga);
  assert.equal((await set({ personName: "zz erik", branchId: blok })).status, 409);
  assert.equal((await set({ personName: "ZZ Zian", staffId: erik, branchId: blok })).status, 400);
  assert.equal((await set({ branchId: blok })).status, 400);
  assert.equal((await set({ staffId: erik, branchId: null })).status, 400);
  assert.equal((await set({ staffId: dapur, branchId: blok })).status, 400);

  const link = await send(admin, "POST", "/api/admin/schedules/link", { personName: "ZZ Zian", staffId: baru });
  assert.equal(link.status, 200, link.text);
  assert.equal((await effective(today)).get("ZZ Baru")?.branchId, blok);
  assert.equal((await effective(addDays(today, 1))).get("ZZ Baru")?.branchId, marga);
});

test("hanya yang berwenang yang bisa mengatur dan menghapus jadwal", async () => {
  assert.equal((await set({ staffId: erik, branchId: blok }, erik)).status, 403);
  assert.equal((await set({ staffId: erik, branchId: blok }, dapur)).status, 403);
  const id = await ok({ staffId: erik, branchId: blok });
  assert.equal((await send(erik, "DELETE", `/api/admin/schedules/${id}`)).status, 403);
  const board = await send(admin, "GET", `/admin/jadwal?tanggal=${today}`);
  assert.equal(board.status, 200);
  assert.ok(board.text.includes("Belum dijadwalkan"));
  // Pengalihan bisa dikirim sebagai 200; yang penting isinya tidak ikut.
  const denied = await send(erik, "GET", `/admin/jadwal?tanggal=${today}`);
  assert.ok(!denied.text.includes("Belum dijadwalkan"));
  assert.equal((await send(admin, "DELETE", `/api/admin/schedules/${id}`)).status, 200);
  assert.equal((await send(admin, "DELETE", `/api/admin/schedules/${id}`)).status, 404);
  assert.equal((await effective(today)).get("ZZ Erik"), undefined);
});

test("cabang terisi dari jadwal, dan pindah mendadak tidak menahan staff", async () => {
  await ok({ staffId: erik, branchId: blok });
  assert.ok((await send(erik, "GET", "/shift/open")).text.includes("Cabang sesuai jadwalmu"));
  assert.ok(!(await send(rehan, "GET", "/shift/open")).text.includes("Cabang sesuai jadwalmu"));

  const moved = await write(erik, { branchId: marga, moveReason: "Menggantikan teman" });
  assert.equal(moved.status, 201, moved.text);
  const now = (await effective(day)).get("ZZ Erik");
  assert.equal(now?.branchId, marga);
  assert.equal(now?.isSudden, true);
  assert.equal(now?.note, "Menggantikan teman");
  assert.equal((await effective(addDays(day, 1))).get("ZZ Erik")?.branchId, blok);
  const audits = await pool.query("SELECT 1 FROM audit_logs WHERE actor_id=$1 AND action='SCHEDULE_MOVE'", [erik]);
  assert.equal(audits.rows.length, 1);

  // Belum dijadwalkan dan tanpa alasan: tetap bisa, tanpa kabar pindah.
  const free = await write(rehan, { branchId: blok });
  assert.equal(free.status, 201, free.text);
  assert.equal((await effective(day)).get("ZZ Rehan")?.branchId, blok);
  const none = await pool.query("SELECT 1 FROM audit_logs WHERE actor_id=$1 AND action='SCHEDULE_MOVE'", [rehan]);
  assert.equal(none.rows.length, 0);
});

test("dapur mencatat untuk orang di cabang lain: jadwalnya ikut pindah", async () => {
  await ok({ staffId: erik, branchId: blok });
  const written = await write(dapur, { branchId: marga, recipientId: erik });
  assert.equal(written.status, 201, written.text);
  assert.equal((await effective(day)).get("ZZ Erik")?.branchId, marga);
});

test("teman sejadwal boleh gabung; yang training tidak menanggung selisih kas", async () => {
  const shiftId = randomUUID();
  await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,0)", [shiftId, erik, blok]);
  const join = (userId: string) => send(userId, "POST", `/api/shifts/${shiftId}/join`);
  assert.equal((await join(rehan)).status, 403);
  await ok({ staffId: rehan, branchId: blok });
  await ok({ staffId: baru, branchId: blok, isTraining: true });
  assert.ok((await send(rehan, "GET", "/shift/open")).text.includes("Gabung shift"));
  assert.equal((await join(rehan)).status, 200);
  assert.equal((await join(baru)).status, 200);
  await pool.query("UPDATE shifts SET status='CLOSED', settlement_status='PENDING', closed_at=now(), closing_cash=0, expected_cash=9000, cash_difference=-9000 WHERE id=$1", [shiftId]);

  const { getShiftTotalsByStaff } = await import("../src/queries/reports");
  const totals = new Map(
    (await getShiftTotalsByStaff({ fromKey: today, toKey: today, branchId: blok })).map(
      (row) => [row.staffId, row],
    ),
  );
  assert.equal(totals.get(erik)?.cashShortage, -9000);
  assert.equal(totals.get(rehan)?.sharedCashDifference, -9000);
  assert.equal(totals.get(baru)?.cashShortage, 0);
  assert.equal(totals.get(baru)?.sharedCashDifference, 0);
  assert.equal(totals.get(baru)?.shiftCount, 1);
  const detail = await send(admin, "GET", `/shifts/${shiftId}`);
  assert.ok(detail.text.includes("kecuali yang training"));
});
