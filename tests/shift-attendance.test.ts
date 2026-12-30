// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/shift-attendance.test.ts
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { clearHandovers, seedHandover } from "./handover-fixture";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const unitId = randomUUID();
const branchId = randomUUID();
const productId = randomUUID();
const ani = randomUUID();
const budi = randomUUID();
const luar = randomUUID();
const admin = randomUUID();
const people = [ani, budi, luar, admin];
const POINT = { latitude: -6.9, longitude: 107.6 };
const REASON = "Kamera HP rusak";
// PNG 1x1 yang sah.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function send(userId: string, method: string, path: string, body?: unknown) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const form = body instanceof FormData;
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: "manual",
    headers: {
      Cookie: `cibom_session=${jwt}`,
      ...(form || body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: form ? body : body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let json: any = {};
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: response.status, body: json, html: text.replaceAll("<!-- -->", "") };
}

const one = async (sql: string, params: unknown[] = []) =>
  (await pool.query(sql, params)).rows[0];

function attend(
  userId: string,
  shiftId: string,
  kind: "IN" | "OUT",
  values: Record<string, unknown> = {},
  photo?: Buffer,
) {
  const form = new FormData();
  form.append("kind", kind);
  const all = photo ? values : { photoIssue: REASON, ...values };
  for (const [key, value] of Object.entries(all)) {
    if (value !== undefined) form.append(key, String(value));
  }
  if (photo) {
    form.append("photo", new Blob([new Uint8Array(photo)], { type: "image/png" }), "absen.png");
  }
  return send(userId, "POST", `/api/shifts/${shiftId}/attendance`, form);
}

const record = (shiftId: string, staffId: string, kind: string) =>
  one("SELECT * FROM shift_attendances WHERE shift_id=$1 AND staff_id=$2 AND kind=$3", [shiftId, staffId, kind]);

async function openTogether() {
  const opened = await send(ani, "POST", "/api/shifts", {
    handoverId: await seedHandover(pool, {
      staffId: ani,
      branchId,
      items: [{ productId, qty: 5 }],
    }),
  });
  assert.equal(opened.status, 201, JSON.stringify(opened.body));
  const shiftId = opened.body.shiftId as string;
  assert.equal((await send(budi, "POST", `/api/shifts/${shiftId}/join`)).status, 200);
  return shiftId;
}

async function close(userId: string, shiftId: string) {
  const stock = await one("SELECT id FROM shift_stock WHERE shift_id=$1", [shiftId]);
  const closed = await send(userId, "POST", `/api/shifts/${shiftId}/close`, {
    closingCash: 0,
    stockCounts: [{ shiftStockId: stock.id, physicalStock: 5, wasteQty: 0 }],
  });
  assert.equal(closed.status, 200, JSON.stringify(closed.body));
}

const saveBranch = (extra: Record<string, unknown> = {}) =>
  send(admin, "PATCH", `/api/admin/branches/${branchId}`, {
    name: `ZZ Absen ${branchId}`.slice(0, 60),
    businessUnitId: unitId,
    isActive: true,
    joinStaffIds: [ani, budi],
    ...extra,
  });

async function clearShifts() {
  await clearHandovers(pool, [branchId]);
  await pool.query("DELETE FROM shifts WHERE branch_id=$1", [branchId]);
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
  await pool.query("INSERT INTO branches (id, name, business_unit_id) VALUES ($1::uuid, $2, $3)", [branchId, `ZZ ${branchId}`, unitId]);
  await pool.query("INSERT INTO products (id, name, category, sell_price, business_unit_id) VALUES ($1::uuid, $2, 'Snack', 5000, $3)", [productId, `ZZ ${productId}`, unitId]);
});

beforeEach(async () => {
  await clearShifts();
  await pool.query("UPDATE branches SET latitude=NULL, longitude=NULL WHERE id=$1", [branchId]);
  assert.equal((await saveBranch({ hours: null })).status, 200);
});

after(async () => {
  await clearShifts();
  await pool.query("DELETE FROM products WHERE id=$1", [productId]);
  await pool.query("DELETE FROM branches WHERE id=$1", [branchId]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [people]);
  await pool.query("DELETE FROM business_units WHERE id=$1", [unitId]);
  await pool.end();
  const { pool: appPool } = await import("../src/db");
  await appPool.end();
});

test("tiap orang absen sendiri, sekali, dan hanya di shift-nya", async () => {
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN", POINT)).status, 201);
  assert.equal(await record(shiftId, budi, "IN"), undefined);
  assert.equal((await attend(luar, shiftId, "IN")).status, 403);

  // Kirim ulang, juga yang bersamaan, tetap satu catatan dan jam pertama.
  const first = await record(shiftId, ani, "IN");
  const again = await attend(ani, shiftId, "IN", { photoIssue: "Alasan lain" });
  assert.equal(again.status, 201);
  assert.equal(again.body.recordedAt, first.recorded_at.toISOString());
  const both = await Promise.all([attend(budi, shiftId, "IN"), attend(budi, shiftId, "IN")]);
  assert.deepEqual(both.map((r) => r.status), [201, 201]);
  assert.equal((await one("SELECT count(*)::int AS n FROM shift_attendances WHERE shift_id=$1", [shiftId])).n, 2);
});

test("tanpa foto wajib ada alasan; lokasi bermasalah hanya jadi tanda", async () => {
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN", { photoIssue: "" })).status, 400);
  const sent = await attend(ani, shiftId, "IN", { locationIssue: "DENIED" });
  assert.equal(sent.status, 201);
  const row = await record(shiftId, ani, "IN");
  assert.equal(row.photo_issue, REASON);
  assert.equal(row.location_issue, "DENIED");
  // Koordinat ngawur tidak menggagalkan absen.
  assert.equal((await attend(budi, shiftId, "IN", { latitude: 999, longitude: "x" })).status, 201);
  assert.equal((await record(shiftId, budi, "IN")).location_issue, "UNAVAILABLE");
});

test("foto tersimpan, atau tetap tercatat bila penyimpanan mati", async () => {
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN", POINT, Buffer.from("bukan gambar"))).status, 400);
  assert.equal((await attend(ani, shiftId, "IN", POINT, PNG)).status, 201);
  const row = await record(shiftId, ani, "IN");
  if (row.photo_key) {
    assert.match(row.photo_key, /^attendance\//);
    assert.equal((await send(admin, "GET", `/api/files/${row.photo_key}`)).status, 200);
    assert.equal((await send(budi, "GET", `/api/files/${row.photo_key}`)).status, 403);
  } else {
    assert.equal(row.photo_issue, "Foto gagal disimpan oleh sistem");
  }
  const upload = new FormData();
  upload.append("file", new Blob([new Uint8Array(PNG)], { type: "image/png" }), "a.png");
  upload.append("folder", "attendance");
  assert.equal((await send(ani, "POST", "/api/uploads/proof", upload)).status, 400);
});

test("absen pulang setelah shift ditutup, juga untuk teman yang tidak menutup", async () => {
  const shiftId = await openTogether();
  assert.match((await send(ani, "GET", "/shift/pos")).html, /Kamu belum absen masuk/);
  assert.equal((await attend(ani, shiftId, "IN")).status, 201);
  assert.doesNotMatch((await send(ani, "GET", "/shift/pos")).html, /Kamu belum absen/);
  assert.equal((await attend(ani, shiftId, "OUT")).status, 409, "belum ditutup");

  // Tutup shift tidak pernah menunggu absen siapa pun.
  await close(ani, shiftId);
  assert.equal((await attend(budi, shiftId, "IN")).status, 409, "terlambat absen masuk");
  assert.match((await send(budi, "GET", "/dashboard")).html, /Kamu belum absen pulang/);
  assert.equal((await send(budi, "GET", "/shift/absen")).status, 200);
  assert.equal((await attend(ani, shiftId, "OUT")).status, 201);
  assert.equal((await attend(budi, shiftId, "OUT")).status, 201);
  assert.doesNotMatch((await send(budi, "GET", "/dashboard")).html, /Kamu belum absen/);

  // Dibuka kembali admin untuk koreksi: tidak meminta absen lagi.
  assert.equal(
    (await send(admin, "PATCH", `/api/admin/shifts/${shiftId}/reopen`, { reason: "Koreksi hitungan uang fisik" })).status,
    200,
  );
  assert.doesNotMatch((await send(budi, "GET", "/shift/pos")).html, /Kamu belum absen/);
});

test("admin dikabari hanya bila absen bertanda atau tidak ada", async () => {
  const { attendanceFlagNotification, missingAttendanceNotification } =
    await import("../src/services/attendance-notifications");
  await pool.query("UPDATE branches SET latitude=$2, longitude=$3 WHERE id=$1", [branchId, POINT.latitude, POINT.longitude]);
  const shiftId = await openTogether();
  // Alasan tanpa foto selalu tanda; absen yang lengkap tidak dikabarkan.
  assert.equal((await attend(ani, shiftId, "IN", { latitude: -6.905, longitude: 107.6 })).status, 201);
  const row = await record(shiftId, ani, "IN");
  const flagged = await attendanceFlagNotification(row.id);
  assert.match(flagged!.title, /^Absen masuk: ZZ/);
  assert.match(flagged!.body, /^ZZ Ani, jam .*Tanpa foto, 556 m dari cabang\.$/);
  await pool.query("UPDATE shift_attendances SET photo_key='attendance/x', photo_issue=NULL, distance_m=20 WHERE id=$1", [row.id]);
  assert.equal(await attendanceFlagNotification(row.id), null);
  await pool.query("UPDATE shift_attendances SET off_minutes=1 WHERE id=$1", [row.id]);
  assert.match((await attendanceFlagNotification(row.id))!.body, /Terlambat 1 menit/);

  await close(ani, shiftId);
  const missing = await missingAttendanceNotification(shiftId);
  assert.match(missing!.body, /^ZZ Budi jaga/);
  await pool.query("UPDATE shift_attendances SET staff_id=$2 WHERE id=$1", [row.id, budi]);
  assert.match((await missingAttendanceNotification(shiftId))!.body, /^ZZ Ani jaga/);
});

test("absen pulang ditolak setelah 3 jam", async () => {
  const shiftId = await openTogether();
  await close(ani, shiftId);
  await pool.query("UPDATE shifts SET closed_at = now() - interval '4 hours' WHERE id=$1", [shiftId]);
  assert.equal((await attend(ani, shiftId, "OUT")).status, 409);
  assert.doesNotMatch((await send(ani, "GET", "/dashboard")).html, /Kamu belum absen/);
});

test("anggota keluar lalu kembali: absen masuk tetap, absen pulang diulang", async () => {
  const shiftId = await openTogether();
  assert.equal((await attend(budi, shiftId, "IN")).status, 201);
  assert.equal((await send(budi, "POST", `/api/shifts/${shiftId}/leave`)).status, 200);
  assert.ok(await record(shiftId, budi, "IN"), "bukti hadir tidak hilang");
  assert.equal((await attend(budi, shiftId, "OUT")).status, 201);
  assert.equal((await send(budi, "POST", `/api/shifts/${shiftId}/join`)).status, 200);
  assert.ok(await record(shiftId, budi, "IN"));
  assert.equal(await record(shiftId, budi, "OUT"), undefined);
  await close(ani, shiftId);
  assert.equal((await attend(budi, shiftId, "OUT")).status, 201);
});

test("titik cabang disetujui admin, lalu absen jauh hanya ditandai", async () => {
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN", { ...POINT, accuracy: 12.4 })).status, 201);
  const source = await record(shiftId, ani, "IN");
  assert.equal(source.distance_m, null);
  assert.equal(source.accuracy_m, 12);
  assert.match((await send(admin, "GET", "/admin/absen")).html, /Titik cabang perlu disetujui/);

  const path = `/api/admin/attendance/${source.id}/branch-point`;
  assert.equal((await send(ani, "POST", path)).status, 403);
  assert.equal((await send(admin, "POST", path)).status, 200);
  assert.deepEqual(await one("SELECT latitude, longitude FROM branches WHERE id=$1", [branchId]), POINT);

  assert.equal((await attend(budi, shiftId, "IN", { latitude: -6.905, longitude: 107.6 })).status, 201);
  assert.equal((await record(shiftId, budi, "IN")).distance_m, 556);
  const html = (await send(admin, "GET", `/admin/absen?branchId=${branchId}`)).html;
  assert.match(html, /556 m dari cabang/);
  assert.match((await send(admin, "GET", `/shifts/${shiftId}`)).html, /556 m dari cabang/);
  assert.doesNotMatch((await send(ani, "GET", `/shifts/${shiftId}`)).html, /556 m/);
  assert.doesNotMatch((await send(ani, "GET", "/admin/absen")).html, /556 m|Foto dan lokasi tiap orang/);
});

test("jam cabang: terlambat ditandai dan jam disimpan saat absen", async () => {
  assert.equal((await saveBranch({ hours: { openTime: "25:00", closeTime: "21:00" } })).status, 400);
  assert.equal((await saveBranch({ hours: { openTime: "09:00", closeTime: "09:00" } })).status, 400);
  assert.equal((await saveBranch({ hours: { openTime: "00:00", closeTime: "23:59" } })).status, 200);
  // Klien lama yang tidak mengirim jam tidak menghapusnya.
  assert.equal((await saveBranch()).status, 200);
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN")).status, 201);
  const row = await record(shiftId, ani, "IN");
  assert.equal(row.scheduled_time, "00:00");
  const minutes = Number(
    (await one("SELECT floor(extract(epoch FROM ($1::timestamptz AT TIME ZONE 'Asia/Jakarta')::time) / 60)::int AS n", [row.recorded_at])).n,
  );
  assert.equal(row.off_minutes, minutes);
});

test("toleransi: terlambat dalam batas tidak ditandai, lewat batas ditandai penuh", async () => {
  const setHours = (userId: string, extra: Record<string, unknown>) =>
    send(userId, "PATCH", `/api/admin/branches/${branchId}/hours`, extra);
  // Jam buka dibuat 20 menit yang lalu (WIB), jadi absen sekarang telat 20 menit.
  const { t: openTime, day } = await one(
    "SELECT to_char((now() - interval '20 minutes') AT TIME ZONE 'Asia/Jakarta', 'HH24:MI') t, (now() AT TIME ZONE 'Asia/Jakarta')::date = ((now() - interval '20 minutes') AT TIME ZONE 'Asia/Jakarta')::date AS day",
  );
  if (!day) return; // Tepat setelah tengah malam: jam bukanya jatuh kemarin.
  const hours = { openTime, closeTime: openTime === "23:59" ? "23:58" : "23:59" };
  assert.equal((await setHours(ani, { hours, lateToleranceMin: 30 })).status, 403);
  assert.equal((await setHours(admin, { hours, lateToleranceMin: 7 })).status, 400);
  assert.equal((await setHours(admin, { hours, lateToleranceMin: 30 })).status, 200);
  const shiftId = await openTogether();
  assert.equal((await attend(ani, shiftId, "IN")).status, 201);
  assert.equal((await record(shiftId, ani, "IN")).off_minutes, 0);

  assert.equal((await setHours(admin, { hours, lateToleranceMin: 10 })).status, 200);
  assert.equal((await attend(budi, shiftId, "IN")).status, 201);
  assert.ok((await record(shiftId, budi, "IN")).off_minutes >= 20);
  assert.equal((await setHours(admin, { hours: null, lateToleranceMin: 0 })).status, 200);
});
