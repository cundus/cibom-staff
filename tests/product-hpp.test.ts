// Requires a local database and `pnpm dev` for the integration test:
// node --env-file=.env --import tsx --test tests/product-hpp.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { SignJWT } from "jose";
import { productSchema, productUpdateSchema } from "../src/lib/validation";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

const baseProduct = {
  name: "Produk HPP QA",
  category: "Gorengan",
  sellPrice: 5_000,
};

test("productSchema validation accepts HPP and defaults it to 0", () => {
  const withHpp = productSchema.safeParse({ ...baseProduct, hpp: 2_500 });
  assert.equal(withHpp.success, true);
  if (withHpp.success) assert.equal(withHpp.data.hpp, 2_500);

  const zero = productSchema.safeParse({ ...baseProduct, hpp: 0 });
  assert.equal(zero.success, true);
  if (zero.success) assert.equal(zero.data.hpp, 0);

  const omitted = productSchema.safeParse(baseProduct);
  assert.equal(omitted.success, true, "HPP is optional for quick product adds");
  if (omitted.success) assert.equal(omitted.data.hpp, 0);

  assert.equal(
    productSchema.safeParse({ ...baseProduct, hpp: -1 }).success,
    false,
    "negative HPP must be rejected",
  );
  assert.equal(
    productSchema.safeParse({ ...baseProduct, hpp: 1_500.5 }).success,
    false,
    "decimal HPP must be rejected",
  );
});

test("productUpdateSchema validation rejects invalid HPP", () => {
  const update = { ...baseProduct, isActive: true };

  const withHpp = productUpdateSchema.safeParse({ ...update, hpp: 1_750 });
  assert.equal(withHpp.success, true);
  if (withHpp.success) assert.equal(withHpp.data.hpp, 1_750);

  const omitted = productUpdateSchema.safeParse(update);
  assert.equal(omitted.success, true);
  // Tidak dikirim berarti HPP lama dipertahankan, bukan menjadi nol.
  if (omitted.success) assert.equal(omitted.data.hpp, undefined);

  assert.equal(
    productUpdateSchema.safeParse({ ...update, hpp: -100 }).success,
    false,
    "negative HPP must be rejected",
  );
  assert.equal(
    productUpdateSchema.safeParse({ ...update, hpp: 99.9 }).success,
    false,
    "decimal HPP must be rejected",
  );
});

test("HPP snapshots stay frozen after the product HPP changes", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }
  if (new URL(databaseUrl).hostname !== "localhost") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }
  if (!process.env.SESSION_SECRET) {
    t.skip("SESSION_SECRET tidak diset");
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("select 1");
  } catch {
    await pool.end();
    t.skip("PostgreSQL lokal tidak aktif");
    return;
  }

  try {
    const ping = await fetch(`${base}/api/products`);
    if (ping.status >= 500) {
      await pool.end();
      t.skip("Server lokal tidak aktif");
      return;
    }
  } catch {
    await pool.end();
    t.skip("Server lokal tidak aktif");
    return;
  }

  const suffix = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const staffId = randomUUID();
  const branchId = randomUUID();
  const productId = randomUUID();
  let shiftId: string | null = null;

  const productName = `Produk HPP ${suffix}`;
  const branchName = `Cabang HPP ${suffix}`;

  async function updateProductHpp(hpp: number, auth: string) {
    return fetch(`${base}/api/admin/products/${productId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify({
        name: productName,
        category: "Gorengan",
        sellPrice: 5_000,
        hpp,
        isActive: true,
      }),
    });
  }

  try {
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'HPP Admin', $2, 'unused', 'ADMIN')`,
      [adminId, `hpp_admin_${suffix}`],
    );
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'HPP Staff', $2, 'unused', 'STAFF_PENJUALAN')`,
      [staffId, `hpp_staff_${suffix}`],
    );
    await pool.query(
      "INSERT INTO branches (id, name) VALUES ($1::uuid, $2)",
      [branchId, branchName],
    );
    await pool.query(
      `INSERT INTO products (id, name, category, sell_price, hpp)
       VALUES ($1::uuid, $2, 'Gorengan', 5000, 3000)`,
      [productId, productName],
    );

    const admin = await cookie(adminId);
    const staff = await cookie(staffId);

    // 1. Admin mengubah HPP → audit log mencatat nilai sebelum & sesudah.
    const firstUpdate = await updateProductHpp(4_000, admin);
    assert.equal(firstUpdate.status, 200);

    const { rows: audits } = await pool.query(
      `SELECT action, before, after FROM audit_logs
        WHERE entity_id = $1 AND action = 'PRODUCT_UPDATE'
        ORDER BY created_at`,
      [productId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].before.hpp, 3_000);
    assert.equal(audits[0].after.hpp, 4_000);

    // 2. Staff membuka shift → HPP produk di-snapshot ke shift_stock.
    const openResponse = await fetch(`${base}/api/shifts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        handoverId: await seedHandover(pool, {
          staffId,
          branchId,
          items: [{ productId, qty: 10 }],
        }),
      }),
    });
    assert.equal(openResponse.status, 201);
    const openBody = await openResponse.json();
    shiftId = openBody.shiftId as string;
    assert.ok(shiftId);

    const { rows: [stock] } = await pool.query(
      "SELECT id, unit_hpp FROM shift_stock WHERE shift_id = $1",
      [shiftId],
    );
    assert.equal(stock.unit_hpp, 4_000);

    // 3. Buat transaksi → HPP snapshot ikut ke transaction_items.
    const saleResponse = await fetch(
      `${base}/api/shifts/${shiftId}/transactions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: staff },
        body: JSON.stringify({
          items: [{ shiftStockId: stock.id, quantity: 2 }],
          paymentMethod: "CASH",
          cashReceived: 10_000,
        }),
      },
    );
    assert.equal(saleResponse.status, 201);

    const { rows: [item] } = await pool.query(
      `SELECT unit_price, unit_hpp FROM transaction_items
        WHERE shift_stock_id = $1`,
      [stock.id],
    );
    assert.equal(item.unit_price, 5_000);
    assert.equal(item.unit_hpp, 4_000);

    // 4. HPP produk diubah lagi → snapshot transaksi lama tidak boleh berubah.
    const secondUpdate = await updateProductHpp(5_500, admin);
    assert.equal(secondUpdate.status, 200);

    const { rows: [product] } = await pool.query(
      "SELECT hpp FROM products WHERE id = $1",
      [productId],
    );
    assert.equal(product.hpp, 5_500);

    const { rows: [frozenStock] } = await pool.query(
      "SELECT unit_hpp FROM shift_stock WHERE id = $1",
      [stock.id],
    );
    assert.equal(frozenStock.unit_hpp, 4_000);

    const { rows: [frozenItem] } = await pool.query(
      "SELECT unit_hpp FROM transaction_items WHERE shift_stock_id = $1",
      [stock.id],
    );
    assert.equal(frozenItem.unit_hpp, 4_000);
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE entity_id = $1", [productId]);
    if (shiftId) {
      await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
      await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
      await clearHandovers(pool, [branchId]);
      await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    }
    await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [adminId, staffId],
    ]);
    await pool.end();
  }
});
