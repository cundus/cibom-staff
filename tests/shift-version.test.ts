// Butuh database lokal dan server yang berjalan:
// node --env-file=.env --import tsx --test tests/shift-version.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

test("penanda shift, stok multi-produk, review massal, dan cache master", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staffId, mateId, adminId, branchId, shiftId, categoryId] = Array.from(
    { length: 6 },
    () => randomUUID(),
  );
  const stockIds = [randomUUID(), randomUUID()];
  const allocationId = randomUUID();
  const tag = randomUUID().slice(0, 8);

  async function call(userId: string, path: string, method = "GET", body?: unknown) {
    const jwt = await new SignJWT({ sub: userId, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return fetch(`${base}${path}`, {
      method,
      headers: {
        Cookie: `cibom_session=${jwt}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function version(userId = staffId): Promise<string | null> {
    const response = await call(userId, "/api/shifts/active/version");
    assert.equal(response.status, 200);
    return (await response.json()).version;
  }
  /** Jalankan perubahan lalu pastikan penandanya ikut berubah. */
  async function changes(label: string, action: () => Promise<unknown>) {
    const before = await version();
    await action();
    assert.notEqual(await version(), before, label);
  }
  const sell = (quantities: number[]) =>
    call(staffId, `/api/shifts/${shiftId}/transactions`, "POST", {
      items: quantities.map((quantity, i) => ({
        shiftStockId: stockIds[i],
        quantity,
      })),
      paymentMethod: "CASH",
      cashReceived: 1_000_000,
    });
  const soldQty = async () =>
    (
      await pool.query(
        "SELECT sold_qty FROM shift_stock WHERE shift_id = $1 ORDER BY sort_order",
        [shiftId],
      )
    ).rows.map((row) => row.sold_qty);

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [mateId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Version QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query(
      "INSERT INTO branches (id, name, business_unit_id) SELECT $1::uuid, $2, id FROM business_units ORDER BY sort_order LIMIT 1",
      [branchId, `Version QA ${tag}`],
    );
    assert.equal(await version(), null, "tanpa shift aktif");
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    for (const [i, id] of stockIds.entries()) {
      await pool.query(
        `INSERT INTO shift_stock (id, shift_id, product_name, category, unit_price, opening_stock, sort_order)
         VALUES ($1,$2,$3,'Snack',5000,10,$4)`,
        [id, shiftId, `Version QA ${i}`, i],
      );
    }

    const first = await version();
    assert.ok(first);
    assert.equal(await version(), first, "stabil tanpa perubahan");
    assert.equal(await version(mateId), null, "bukan anggota shift");

    // Satu UPDATE untuk semua produk: jumlah tiap produk tidak tertukar.
    await changes("penjualan", async () =>
      assert.equal((await sell([2, 3])).status, 201),
    );
    assert.deepEqual(await soldQty(), [2, 3]);
    assert.equal((await sell([1, 8])).status, 409, "melebihi stok");
    assert.deepEqual(await soldQty(), [2, 3], "gagal berarti batal semua");

    await changes("kiriman restock", () =>
      pool.query(
        `INSERT INTO stock_allocations (id, type, status, branch_id, shift_id, allocation_date, created_by_id)
         VALUES ($1,'RESTOCK','PENDING',$2,$3,current_date,$4)`,
        [allocationId, branchId, shiftId, adminId],
      ),
    );
    await changes("teman bergabung", () =>
      pool.query(
        "INSERT INTO shift_members (shift_id, staff_id, is_active) VALUES ($1,$2,true)",
        [shiftId, mateId],
      ),
    );
    assert.equal(await version(mateId), await version(), "sama untuk teman");

    // Review massal: yang masih PENDING berhasil, sisanya punya pesan jelas.
    await pool.query(
      "INSERT INTO expense_categories (id, name) VALUES ($1,$2)",
      [categoryId, `Lama ${tag}`],
    );
    const [pending, done, missing] = [randomUUID(), randomUUID(), randomUUID()];
    for (const [id, status] of [[pending, "PENDING"], [done, "APPROVED"]]) {
      await pool.query(
        `INSERT INTO shift_expenses (id, shift_id, category_id, description, amount, status, reviewed_by_id, reviewed_at)
         VALUES ($1,$2,$3,'Version QA',1000,$4::expense_status,$5,$6)`,
        [
          id,
          shiftId,
          categoryId,
          status,
          status === "PENDING" ? null : adminId,
          status === "PENDING" ? null : new Date(),
        ],
      );
    }
    await changes("review pengeluaran", async () => {
      const response = await call(adminId, "/api/admin/expenses/bulk", "POST", {
        ids: [done, pending, missing],
        decision: "APPROVED",
      });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.deepEqual(result.succeeded, [pending]);
      assert.deepEqual(
        result.failed.map((item: { id: string }) => item.id),
        [done, missing],
      );
      assert.match(result.failed[0].error, /sudah diproses/);
      assert.match(result.failed[1].error, /tidak ditemukan/);
    });

    // Perubahan master lewat API langsung terlihat walau datanya di-cache.
    const patch = (name: string) =>
      call(adminId, `/api/admin/expense-categories/${categoryId}`, "PATCH", {
        name,
        isActive: true,
        requireReceiptPhoto: false,
        maxAmount: null,
      });
    for (const name of [`Satu ${tag}`, `Dua ${tag}`]) {
      const response = await patch(name);
      assert.equal(response.status, 200, await response.text());
      const html = await (await call(staffId, "/shift/pos")).text();
      assert.ok(html.includes(name), `kasir menampilkan ${name}`);
    }
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE actor_id = $1", [adminId]);
    await pool.query("DELETE FROM stock_allocations WHERE id = $1", [allocationId]);
    await pool.query("DELETE FROM transaction_items WHERE shift_stock_id = ANY($1)", [stockIds]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_members WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [categoryId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[staffId, mateId, adminId]]);
    await pool.end();
  }
});

test("retur setoran: satu batch per produk, tidak ganda setelah dibuka ulang", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staffId, adminId, branchId, shiftId] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );
  const productIds = [randomUUID(), randomUUID(), randomUUID()];
  const remaining = [4, 0, 7];

  async function patch(path: string, body: unknown) {
    const jwt = await new SignJWT({ sub: adminId, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return fetch(`${base}/api/admin/shifts/${shiftId}/settlement${path}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        Cookie: `cibom_session=${jwt}`,
      },
      body: JSON.stringify(body),
    });
  }
  const batches = async () =>
    (
      await pool.query(
        `SELECT product_id, qty_remaining, unit_hpp, note, batch_code
           FROM production_batches WHERE source_shift_id = $1`,
        [shiftId],
      )
    ).rows;

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Retur QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query(
      "INSERT INTO branches (id, name, business_unit_id) SELECT $1::uuid, 'Retur ' || $1::text, id FROM business_units ORDER BY sort_order LIMIT 1",
      [branchId],
    );
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, closed_at)
       VALUES ($1,$2,$3,'CLOSED','PENDING',100000,100000,100000,0,now())`,
      [shiftId, staffId, branchId],
    );
    for (const [i, id] of productIds.entries()) {
      await pool.query(
        `INSERT INTO products (id, name, category, sell_price, business_unit_id)
         SELECT $1::uuid, 'Retur ' || $1::text, 'Snack', 5000, id
           FROM business_units ORDER BY sort_order LIMIT 1`,
        [id],
      );
      await pool.query(
        `INSERT INTO shift_stock
          (shift_id, product_id, product_name, category, unit_price, unit_hpp, opening_stock, physical_stock, sort_order)
         VALUES ($1,$2,$3,'Snack',5000,$4,10,$5,$6)`,
        [shiftId, id, `Retur ${i}`, 1000 + i, remaining[i], i],
      );
    }

    const first = await patch("", { actualSettlement: 100_000 });
    assert.equal(first.status, 200, await first.text());
    const created = await batches();
    assert.deepEqual(
      created
        .map((row) => [productIds.indexOf(row.product_id), row.qty_remaining, row.unit_hpp])
        .sort((a, b) => a[0] - b[0]),
      [
        [0, 4, 1000],
        [2, 7, 1002],
      ],
    );
    for (const row of created) {
      assert.ok(row.note.startsWith(`[RETUR-SHIFT:${shiftId}] `));
    }

    const reopened = await patch("/reopen", {
      reason: "Nominal setoran salah input",
    });
    assert.equal(reopened.status, 200, await reopened.text());
    const again = await patch("", { actualSettlement: 100_000 });
    assert.equal(again.status, 200, await again.text());
    assert.deepEqual(await batches(), created, "tidak ada batch retur ganda");
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE actor_id = $1", [adminId]);
    await pool.query("DELETE FROM production_batches WHERE source_shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM products WHERE id = ANY($1)", [productIds]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1)", [[staffId, adminId]]);
    await pool.end();
  }
});
