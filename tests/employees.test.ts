// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/employees.test.ts
import assert from "node:assert/strict";
import test, { after, before, beforeEach } from "node:test";
import { randomInt, randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { accountMatchFields } from "@/lib/employees";
import { getNavForRole } from "@/lib/navigation";
import { PERMISSIONS, USER_ROLES } from "@/lib/permissions";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const ids = {
  owner: randomUUID(),
  admin: randomUUID(),
  developer: randomUUID(),
  staff: randomUUID(),
  other: randomUUID(),
};
const unique = String(randomInt(10_000_000, 99_999_999));
const staffPhone = `62811${unique}`;
const staffEmail = `zz.${unique}@contoh.test`;
// PNG 1x1
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const niks: string[] = [];

function newNik() {
  const nik = `99${randomInt(1_000_000, 9_999_999)}${randomInt(1_000_000, 9_999_999)}`;
  niks.push(nik);
  return nik;
}

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

const valid = () => ({
  fullName: "ZZ Siti Aminah",
  nik: newNik(),
  address: "Jl. Contoh No. 1 RT 01/02, Bandung",
  birthDate: "1999-05-20",
  gender: "FEMALE",
  maritalStatus: "SINGLE",
  joinedOn: "2025-01-10",
  phone: `0812${unique}`,
  email: `baru.${unique}@contoh.test`,
  emergencyName: "ZZ Ibu Siti",
  emergencyRelation: "PARENT",
  emergencyPhone: "081300001111",
  bankName: "BCA",
  bankAccountNumber: "1234-5678 90",
  hasAccount: "no",
});

async function submit(
  overrides: Record<string, string> = {},
  photo: Buffer | null = PNG,
) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...valid(), ...overrides })) {
    form.append(key, value);
  }
  if (photo) {
    form.append(
      "photo",
      new Blob([new Uint8Array(photo)], { type: "image/png" }),
      "foto.png",
    );
  }
  const response = await fetch(`${base}/api/employees`, {
    method: "POST",
    body: form,
  });
  return { status: response.status, body: await response.json() };
}

const rows = async () =>
  (
    await pool.query("SELECT * FROM employees WHERE nik = ANY($1) ORDER BY created_at", [niks])
  ).rows;

async function manage(
  userId: string | null,
  id: string,
  method: "PATCH" | "DELETE",
  json?: unknown,
) {
  const response = await fetch(`${base}/api/admin/employees/${id}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(userId ? { Cookie: await cookie(userId) } : {}),
    },
    body: json ? JSON.stringify(json) : undefined,
  });
  return response.status;
}

async function clear() {
  for (const row of await rows()) await manage(ids.owner, row.id, "DELETE");
}

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  for (const [id, name, role, phone, email] of [
    [ids.owner, "ZZ Owner", "OWNER", null, null],
    [ids.admin, "ZZ Admin", "ADMIN", null, null],
    [ids.developer, "ZZ Developer", "DEVELOPER", null, null],
    [ids.staff, "ZZ.Andini  Putri", "STAFF_PENJUALAN", staffPhone, staffEmail],
    [ids.other, "ZZ Lain", "STAFF_PRODUKSI", null, null],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role, phone, email) VALUES ($1::uuid, $2, $1::text, 'unused', $3, $4, $5)",
      [id, name, role, phone, email],
    );
  }
});

beforeEach(clear);

after(async () => {
  await clear();
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [Object.values(ids)]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [Object.values(ids)]);
  await pool.end();
});

test("form tersimpan rapi tanpa login dan tidak membocorkan soal akun", async () => {
  const page = await fetch(`${base}/data-karyawan`);
  assert.equal(page.status, 200);

  const sent = await submit();
  assert.equal(sent.status, 201, JSON.stringify(sent.body));
  assert.deepEqual(sent.body, { ok: true });
  const [row] = await rows();
  assert.equal(row.phone, `62812${unique}`);
  assert.equal(row.bank_account_number, "1234567890");
  assert.equal(row.user_id, null);
  assert.equal(row.has_account, false);
  assert.match(row.photo_key, /^employees\//);
});

test("isian salah ditolak per kolom dan tidak tersimpan", async () => {
  for (const [field, value] of [
    ["fullName", ""],
    ["nik", "12345"],
    ["address", "Bandung"],
    ["birthDate", "2099-01-01"],
    ["birthDate", "1999-02-31"],
    ["gender", "X"],
    ["maritalStatus", ""],
    ["joinedOn", "1990-01-01"],
    ["phone", "abc"],
    ["email", "bukan-email"],
    ["emergencyRelation", "TEMAN"],
    ["emergencyPhone", `0812${unique}`],
    ["bankAccountNumber", "12"],
    ["hasAccount", ""],
  ]) {
    const result = await submit({ [field]: value });
    assert.equal(result.status, 400, `${field}=${value}`);
    assert.ok(result.body.fields[field], `${field}=${value}`);
  }
  assert.ok((await submit({}, null)).body.fields.photo);
  assert.equal((await submit({}, Buffer.from("bukan gambar"))).status, 400);
  assert.equal((await rows()).length, 0);
});

test("NIK yang sama hanya tersimpan sekali, juga saat dikirim bersamaan", async () => {
  const nik = newNik();
  const results = await Promise.all([submit({ nik }), submit({ nik }), submit({ nik })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  assert.equal((await rows()).length, 1);
});

test("akun ditautkan otomatis hanya bila HP, email, dan nama semuanya sama", async () => {
  const same = {
    fullName: "zz andini putri",
    phone: `0811${unique}`,
    email: staffEmail.toUpperCase(),
    hasAccount: "yes",
  };
  for (const partial of [
    { fullName: "ZZ Andini Putri Lestari" },
    { phone: `0812${unique}` },
    { email: `beda.${unique}@contoh.test` },
  ]) {
    assert.equal((await submit({ ...same, ...partial })).status, 201);
  }
  assert.deepEqual((await rows()).map((r) => r.user_id), [null, null, null]);
  await clear();

  assert.equal((await submit(same)).status, 201);
  assert.equal((await rows())[0].user_id, ids.staff);

  // Akun yang sudah tertaut tidak bisa diambil data kedua.
  assert.equal((await submit(same)).status, 201);
  assert.deepEqual((await rows()).map((r) => r.user_id), [ids.staff, null]);

  assert.deepEqual(
    accountMatchFields(
      { name: "Orang Lain", phone: `0811${unique}`, email: null },
      { name: "ZZ", phone: staffPhone, email: null },
    ),
    ["phone"],
  );
});

test("hanya owner yang bisa melihat dan mengubah data karyawan", async () => {
  const submission = { fullName: "ZZ Rahasia Banget" };
  assert.equal((await submit(submission)).status, 201);
  const [row] = await rows();
  const view = async (userId: string | null, path: string) =>
    fetch(`${base}${path}`, {
      headers: userId ? { Cookie: await cookie(userId) } : {},
      redirect: "manual",
    });

  for (const userId of [null, ids.admin, ids.developer, ids.staff, ids.other]) {
    const page = await view(userId, "/admin/karyawan");
    const html = await page.text();
    assert.ok(!html.includes(row.nik) && !html.includes("ZZ Rahasia Banget"));
    const photo = await view(userId, `/api/files/${row.photo_key}`);
    assert.ok([401, 403].includes(photo.status));
    assert.ok([401, 403].includes(await manage(userId, row.id, "PATCH", { userId: ids.other })));
    assert.ok([401, 403].includes(await manage(userId, row.id, "DELETE")));
  }
  assert.equal((await rows())[0].user_id, null);

  const page = await view(ids.owner, "/admin/karyawan");
  assert.equal(page.status, 200);
  assert.ok((await page.text()).includes(row.nik));
  const photo = await view(ids.owner, `/api/files/${row.photo_key}`);
  assert.equal(photo.status, 200);
  assert.match(photo.headers.get("cache-control") ?? "", /no-store/);

  // Walau semua izin dicentang di halaman Hak akses, menunya tetap milik owner.
  for (const role of USER_ROLES) {
    const visible = getNavForRole(role, PERMISSIONS)
      .flatMap((group) => group.items)
      .some((item) => item.href === "/admin/karyawan");
    assert.equal(visible, role === "OWNER", role);
  }
});

test("owner menautkan, melepas, dan menghapus; audit tanpa data pribadi", async () => {
  assert.equal((await submit()).status, 201);
  assert.equal((await submit()).status, 201);
  const [first, second] = await rows();

  assert.equal(await manage(ids.owner, first.id, "PATCH", { userId: ids.other }), 200);
  assert.equal(await manage(ids.owner, second.id, "PATCH", { userId: ids.other }), 409);
  assert.equal(await manage(ids.owner, first.id, "PATCH", { userId: randomUUID() }), 404);
  assert.equal((await rows())[0].user_id, ids.other);
  assert.equal(await manage(ids.owner, first.id, "PATCH", { userId: null }), 200);
  assert.equal((await rows())[0].user_id, null);

  assert.equal(await manage(ids.owner, first.id, "DELETE"), 200);
  assert.equal(await manage(ids.owner, first.id, "DELETE"), 404);
  const gone = await fetch(`${base}/api/files/${first.photo_key}`, {
    headers: { Cookie: await cookie(ids.owner) },
  });
  assert.equal(gone.status, 404, "foto ikut terhapus");
  assert.equal((await submit({ nik: first.nik })).status, 201, "bisa isi ulang");

  const audits = await pool.query(
    "SELECT action, before, after FROM audit_logs WHERE entity_id = $1 ORDER BY created_at",
    [first.id],
  );
  assert.deepEqual(
    audits.rows.map((row) => row.action),
    ["EMPLOYEE_LINK", "EMPLOYEE_UNLINK", "EMPLOYEE_DELETE"],
  );
  const text = JSON.stringify(audits.rows);
  for (const secret of [first.nik, first.bank_account_number, first.phone, first.address]) {
    assert.ok(!text.includes(secret));
  }
});
