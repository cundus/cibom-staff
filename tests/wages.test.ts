// Requires a local database and server, like shift-expenses.test.ts.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import { looksLikeDailyWage, maxWageAmount } from "../src/lib/wages";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const [owner, admin, adi, budi, magang, branchA, branchB, shiftA, shiftB, category] =
  Array.from({ length: 10 }, () => randomUUID());
const people = [owner, admin, adi, budi, magang];
const extraName = `ZZ Ujang ${randomUUID().slice(0, 8)}`;
const today = jakartaDateKey();

async function call(
  path: string,
  userId: string,
  body?: unknown,
  method = body ? "POST" : "GET",
) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: `cibom_session=${jwt}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, text, json: body ? JSON.parse(text) : null };
}
const wage = (shiftId: string, userId: string, body: unknown) =>
  call(`/api/shifts/${shiftId}/wages`, userId, body);
const rate = (body: object, userId = owner) =>
  call("/api/admin/wages", userId, { monthlyAmount: 300_000, startDate: today, ...body });
const wagesOf = async (shiftId: string) =>
  (
    await pool.query(
      "SELECT id, amount, status, description, is_above_limit, limit_reason, wage_date, wage_rate FROM shift_expenses WHERE shift_id = $1 ORDER BY created_at",
      [shiftId],
    )
  ).rows;

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  for (const [id, role, name] of [
    [owner, "OWNER", "ZZ Owner"],
    [admin, "ADMIN", "ZZ Admin"],
    [adi, "STAFF_PENJUALAN", "ZZ Adi"],
    [budi, "STAFF_PENJUALAN", "ZZ Budi"],
    [magang, "STAFF_PENJUALAN", "ZZ Magang"],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)",
      [id, name, role],
    );
  }
  for (const id of [branchA, branchB]) {
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'ZZ ' || $1::text)", [id]);
  }
  await pool.query("INSERT INTO expense_categories (id, name, max_amount) VALUES ($1::uuid, $1::text, 100000)", [category]);
  await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1, $2, $3, 500000), ($4, $5, $6, 0)", [shiftA, adi, branchA, shiftB, budi, branchB]);
  await pool.query("INSERT INTO shift_members (shift_id, staff_id, is_active, is_training) VALUES ($1, $2, true, true)", [shiftA, magang]);
});

after(async () => {
  await pool.query("DELETE FROM shift_expenses WHERE shift_id = ANY($1)", [[shiftA, shiftB]]);
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1)", [people]);
  await pool.query("DELETE FROM wage_people WHERE user_id = ANY($1) OR name = $2", [people, extraName]);
  await pool.query("DELETE FROM shifts WHERE id = ANY($1)", [[shiftA, shiftB]]);
  await pool.query("DELETE FROM branches WHERE id = ANY($1)", [[branchA, branchB]]);
  await pool.query("DELETE FROM expense_categories WHERE id = $1", [category]);
  await pool.query("DELETE FROM users WHERE id = ANY($1)", [people]);
  await pool.end();
});

test("upah yang ditulis di kategori lain dikenali, iuran harian tidak", () => {
  for (const text of ["Harian", "harian kariawan", "Hairan", "Bensin sama harian", "Uang harian:dini, iuran harian 13rb"]) {
    assert.equal(looksLikeDailyWage(text), true, text);
  }
  for (const text of ["Iuran harian", "Beli gas", "Bensin motor"]) {
    assert.equal(looksLikeDailyWage(text), false, text);
  }
  assert.equal(maxWageAmount(70_000), 210_000);
  assert.equal(maxWageAmount(null), 200_000);
});

test("tarif hanya bisa dilihat dan diubah owner", async () => {
  const body = { staffId: adi, dailyAmount: 70_000 };
  for (const id of [admin, adi]) assert.equal((await rate(body, id)).status, 403);
  assert.equal((await rate(body)).status, 200);
  assert.ok((await call("/admin/uang-harian", owner)).text.includes("ZZ Adi"));
  for (const id of [admin, adi]) {
    assert.ok(!(await call("/admin/uang-harian", id)).text.includes("70.000"));
  }
  const { rows } = await pool.query("SELECT before, after, reason FROM audit_logs WHERE actor_id = $1", [owner]);
  assert.equal(rows.length, 1);
  assert.ok(!JSON.stringify(rows).includes("70000"), "nominal tidak masuk audit");
});

test("uang harian per nama: tarif otomatis, sekali sehari, dan wajib ditandai", async () => {
  const close = () => call(`/api/shifts/${shiftA}/close`, adi, { closingCash: 0 });
  const blocked = await close();
  assert.equal(blocked.status, 409, "belum ditandai");
  assert.match(blocked.json.error, /ZZ Adi/);
  assert.doesNotMatch(blocked.json.error, /Magang/, "training tidak ditanya");

  const manual = await call(`/api/shifts/${shiftA}/expenses`, adi, { categoryId: category, description: "Harian", amount: 70_000 });
  assert.equal(manual.status, 400, "pintu kedua ditutup");

  assert.equal((await wage(shiftA, budi, { staffId: adi, taken: true })).status, 409, "bukan anggota shift");
  assert.equal((await wage(shiftA, adi, { staffId: adi, taken: true, amount: 700_000, reason: "Harian saya" })).status, 400, "kelebihan nol");
  assert.equal((await wage(shiftA, adi, { staffId: adi, taken: true, amount: 80_000 })).status, 400, "beda tarif perlu alasan");

  assert.equal((await wage(shiftA, adi, { staffId: adi, taken: false })).status, 200);
  const both = await Promise.all([1, 2].map(() => wage(shiftA, adi, { staffId: adi, taken: true })));
  assert.deepEqual(both.map((item) => item.status), [200, 200], "ketukan ganda aman");
  let rows = await wagesOf(shiftA);
  assert.equal(rows.length, 1);
  assert.deepEqual(
    [rows[0].amount, rows[0].status, rows[0].description, rows[0].wage_date, rows[0].wage_rate, rows[0].is_above_limit],
    [70_000, "PENDING", "Uang harian ZZ Adi", today, 70_000, false],
  );
  assert.equal((await pool.query("SELECT 1 FROM wage_skips WHERE shift_id = $1", [shiftA])).rowCount, 0);

  const elsewhere = await wage(shiftB, budi, { staffId: adi, taken: true });
  assert.equal(elsewhere.status, 409, "cabang lain di hari yang sama");
  assert.match(elsewhere.json.error, /sudah tercatat/);

  // Batal, lalu catat ulang dengan nominal lain.
  assert.equal((await call(`/api/shifts/${shiftA}/expenses/${rows[0].id}/cancel`, adi, { reason: "Salah tandai nominal" }, "PATCH")).status, 200);
  assert.equal((await wage(shiftA, adi, { staffId: adi, taken: true, amount: 80_000, reason: "Lembur malam" })).status, 200);
  rows = await wagesOf(shiftA);
  assert.deepEqual([rows[1].amount, rows[1].is_above_limit, rows[1].limit_reason], [80_000, true, "Lembur malam"]);

  // Orang tanpa akun dan tanpa tarif.
  const added = await rate({ name: extraName, dailyAmount: 0, monthlyAmount: 0 });
  assert.equal(added.status, 200);
  assert.equal((await rate({ name: extraName.toUpperCase(), dailyAmount: 1 })).status, 409, "nama kembar");
  const { personId } = added.json;
  assert.ok((await wage(shiftA, adi, { personId, taken: true })).json.fields.amount);
  assert.equal((await wage(shiftA, adi, { personId, taken: true, amount: 40_000, reason: "Bantu jualan" })).status, 200);

  const screen = await call("/shift/close", adi);
  assert.ok(screen.text.includes(extraName) && screen.text.includes("Sudah diambil"));
  const closed = await close();
  assert.equal(closed.status, 200);
  assert.equal(closed.json.totalExpenses, 120_000);
});

test("yang dikeluarkan dari daftar tidak ditanya dan tidak menahan tutup shift", async () => {
  const off = await rate({ staffId: budi, dailyAmount: 0, monthlyAmount: 0, isActive: false });
  assert.equal(off.status, 200);
  assert.equal((await pool.query("SELECT 1 FROM wage_rates WHERE person_id = $1", [off.json.personId])).rowCount, 0);
  assert.ok(!(await call("/shift/close", budi)).text.includes("Tarif belum diatur owner"));
  assert.equal((await wage(shiftB, budi, { staffId: budi, taken: true })).status, 409);
  assert.ok((await call("/admin/uang-harian", owner)).text.includes("Tidak masuk daftar"));
});

test("kenaikan tarif tidak mengubah tarif lama dan laporan menandai yang belum", async () => {
  const first = await rate({ staffId: budi, dailyAmount: 50_000, startDate: "2026-01-01" });
  await rate({ personId: first.json.personId, dailyAmount: 60_000, startDate: "2099-01-01" });
  assert.equal((await wage(shiftB, budi, { staffId: budi, taken: true })).json.amount, 50_000);
  await pool.query("UPDATE shift_expenses SET status = 'CANCELLED', cancelled_at = now(), cancel_reason = 'uji' WHERE shift_id = $1", [shiftB]);
  assert.equal((await wage(shiftB, budi, { staffId: budi, taken: false })).status, 200);
  assert.equal((await call(`/api/shifts/${shiftB}/close`, budi, { closingCash: 0 })).status, 200, "tidak diambil juga sah");
  const missing = async () =>
    (await call("/admin/uang-harian", owner)).text.includes("Belum tercatat");
  const beforeDelete = await missing();
  await pool.query("DELETE FROM wage_skips WHERE shift_id = $1", [shiftB]);
  assert.deepEqual([beforeDelete, await missing()], [false, true]);
});
