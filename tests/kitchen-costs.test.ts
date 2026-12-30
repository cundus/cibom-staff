// Requires a local database and server, like wages.test.ts.
import assert from "node:assert/strict";
import test, { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import {
  kitchenCostPerPortion,
  kitchenCostSchema,
  monthlyCost,
} from "../src/lib/kitchen-costs";
import { addMonths } from "../src/lib/period";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const [owner, admin, cimol, mozza] = Array.from({ length: 4 }, () => randomUUID());
const tag = `ZZ ${randomUUID().slice(0, 8)}`;
const month = jakartaDateKey().slice(0, 7);

async function call(path: string, userId: string, method: string, body?: unknown) {
  const jwt = await new SignJWT({ sub: userId, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: "manual",
    headers: { "Content-Type": "application/json", Cookie: `cibom_session=${jwt}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, text, json: body ? JSON.parse(text) : null };
}
const cost = (body: object, userId = owner) =>
  call("/api/admin/kitchen-costs", userId, "POST", {
    category: "LAINNYA",
    monthlyAmount: 0,
    dailyAmount: 0,
    workDays: 0,
    startMonth: month,
    ...body,
  });
const portions = (dailyPortions: number | null, userId = owner) =>
  call("/api/admin/kitchen-costs", userId, "PATCH", {
    dailyPortions,
    productionDays: 30,
  });
const price = (margin: number, items: [string, number][], userId = owner) =>
  call("/api/admin/kitchen-prices", userId, "POST", {
    margin,
    items: items.map(([productId, modal]) => ({ productId, modal })),
  });
const prices = async () =>
  Object.fromEntries(
    (
      await pool.query(
        "SELECT product_id, margin, price FROM kitchen_prices WHERE product_id = ANY($1::uuid[])",
        [[cimol, mozza]],
      )
    ).rows.map((row) => [row.product_id, [row.margin, row.price]]),
  );

before(async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  for (const [id, role] of [
    [owner, "OWNER"],
    [admin, "ADMIN"],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, $2, $1::text, 'unused', $3)",
      [id, tag, role],
    );
  }
  await pool.query(
    "INSERT INTO products (id, name, category, sell_price, hpp) VALUES ($1, $3, 'Gorengan', 6000, 2100), ($2, $4, 'Gorengan', 11000, 6500)",
    [cimol, mozza, `${tag} cimol`, `${tag} mozza`],
  );
});

after(async () => {
  await pool.query("DELETE FROM kitchen_costs WHERE name LIKE $1", [`${tag}%`]);
  await pool.query("DELETE FROM kitchen_settings");
  await pool.query("DELETE FROM production_batches WHERE product_id = $1", [cimol]);
  await pool.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [[cimol, mozza]]);
  await pool.query("DELETE FROM audit_logs WHERE actor_id = $1", [owner]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[owner, admin]]);
  await pool.end();
});

test("biaya dapur: hitungan dan validasi", () => {
  assert.equal(
    monthlyCost({ monthlyAmount: 1_000_000, dailyAmount: 50_000, workDays: 26 }),
    2_300_000,
  );
  assert.equal(kitchenCostPerPortion(6_000_000, 30, 1_000), 200);
  assert.equal(kitchenCostPerPortion(6_000_000, 25, 1_000), 240);
  assert.equal(kitchenCostPerPortion(0, 30, 0), 0);
  assert.equal(kitchenCostPerPortion(6_000_000, 30, 0), null);
  const input = {
    category: "GAJI",
    name: "Siti",
    monthlyAmount: 0,
    dailyAmount: 50_000,
    workDays: 0,
    startMonth: "2026-12",
  };
  assert.equal(kitchenCostSchema.safeParse(input).success, false);
  assert.equal(kitchenCostSchema.safeParse({ ...input, workDays: 26 }).success, true);
  assert.equal(
    kitchenCostSchema.safeParse({ ...input, dailyAmount: 0 }).success,
    false,
  );
});

test("modal dan harga dapur mengikuti biaya, khusus owner", async () => {
  // Admin tidak boleh melihat atau mengubah gaji dan harga dapur.
  assert.equal((await cost({ name: `${tag} x`, monthlyAmount: 1 }, admin)).status, 403);
  assert.equal((await portions(10, admin)).status, 403);
  assert.equal((await price(500, [[cimol, 2100]], admin)).status, 403);
  assert.doesNotMatch(
    (await call("/admin/biaya-dapur", admin, "GET")).text,
    /Biaya dapur per porsi/,
  );

  // Gaji 1.000.000 + 50.000 x 26 = 2.300.000, sewa 3.700.000: total 6.000.000.
  const wage = await cost({
    category: "GAJI",
    name: `${tag} gaji`,
    monthlyAmount: 1_000_000,
    dailyAmount: 50_000,
    workDays: 26,
  });
  assert.equal(wage.status, 200);
  const rent = await cost({
    category: "SEWA",
    name: `${tag} sewa`,
    monthlyAmount: 3_700_000,
  });
  assert.equal(rent.status, 200);
  assert.equal(
    (await cost({ name: `${tag.toUpperCase()} SEWA`, monthlyAmount: 1 })).status,
    409,
  );
  assert.equal((await portions(1_000)).status, 200);

  // 6.000.000 / 30 hari / 1.000 porsi = 200 per porsi; modal lama ditolak.
  assert.equal((await price(500, [[cimol, 2100]])).status, 409);
  assert.deepEqual(await prices(), {});
  assert.equal((await price(500, [[cimol, 2300], [mozza, 6700]])).status, 200);
  assert.deepEqual(await prices(), { [cimol]: [500, 2800], [mozza]: [500, 7200] });

  // Sewa naik bulan depan: bulan ini belum berubah.
  assert.equal(
    (
      await cost({
        id: rent.json.id,
        category: "SEWA",
        name: `${tag} sewa`,
        monthlyAmount: 6_700_000,
        startMonth: addMonths(month, 1),
      })
    ).status,
    200,
  );
  assert.equal((await price(600, [[cimol, 2300]])).status, 200);

  // Sewa naik bulan ini: harga tetap, halaman memperingatkan untung menipis.
  await cost({
    id: rent.json.id,
    category: "SEWA",
    name: `${tag} sewa`,
    monthlyAmount: 6_700_000,
  });
  assert.deepEqual((await prices())[cimol], [600, 2900]);
  // Hari ini jadi 500 porsi: bahan 1.050.000 + dapur 9.000.000 / 30 = 2.700/porsi.
  await pool.query(
    "INSERT INTO production_batches (batch_code, product_id, qty_produced, qty_remaining, unit_hpp) VALUES ($1, $2, 500, 500, 2100)",
    [tag, cimol],
  );
  const page = await call("/admin/biaya-dapur", owner, "GET");
  assert.equal(page.status, 200);
  assert.match(page.text, /Modal naik/);
  const day = page.text.match(/\\"day\\":\\"[\d-]+\\",\\"portions\\":500,[^}]*\\"modal\\":(\d+)/);
  assert.equal(day?.[1], "2700");

  // Berhenti = nominal 0; HPP produk tidak pernah ikut berubah.
  assert.equal(
    (await cost({ id: wage.json.id, category: "GAJI", name: `${tag} gaji` })).status,
    200,
  );
  assert.equal((await price(500, [[cimol, 2323]])).status, 200);
  const { rows } = await pool.query("SELECT hpp FROM products WHERE id = $1", [cimol]);
  assert.equal(rows[0].hpp, 2100);

  // Nominal gaji tidak bocor ke audit log yang bisa dibaca admin.
  const audit = await pool.query(
    "SELECT string_agg(coalesce(before::text, '') || coalesce(after::text, '') || reason, ' ') isi FROM audit_logs WHERE actor_id = $1",
    [owner],
  );
  assert.doesNotMatch(audit.rows[0].isi, /1000000|50000|3700000/);
});
