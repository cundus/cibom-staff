// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/shift-reopen.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

test("admin can reopen a closed shift, correct the close, and the action is audited", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const verifiedShiftId = randomUUID();
  const stockId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }
  async function reopen(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/shifts/${id}/reopen`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Cookie: auth } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Reopen QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Reopen QA')", [
      branchId,
    ]);
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, total_sales, total_cash_sales, total_transactions,
         total_items_sold, closed_at)
       VALUES ($1,$2,$3,'CLOSED','PENDING',100000,150000,150000,0,50000,50000,1,1,now())`,
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, actual_settlement, settled_by_id, settled_at, closed_at)
       VALUES ($1,$2,$3,'CLOSED','VERIFIED',100000,150000,150000,0,150000,$4,now(),now())`,
      [verifiedShiftId, staffId, branchId, adminId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock, sold_qty, physical_stock)
       VALUES ($1,$2,'Produk QA','Snack',5000,10,0,10)`,
      [stockId, shiftId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Uang fisik salah hitung Rp 100.000";

    assert.equal((await reopen(shiftId, { reason })).status, 401);
    assert.equal((await reopen(shiftId, { reason }, staff)).status, 403);
    assert.equal((await reopen(shiftId, { reason: "pendek" }, admin)).status, 400);
    assert.equal(
      (await reopen(verifiedShiftId, { reason }, admin)).status,
      409,
      "shift with verified settlement cannot be reopened",
    );

    const response = await reopen(shiftId, { reason }, admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).shift.reopenCount, 1);

    const { rows: [reopened] } = await pool.query(
      `SELECT status, settlement_status, closed_at, closing_cash, expected_cash,
              cash_difference, reopen_count, reopen_reason
         FROM shifts WHERE id = $1`,
      [shiftId],
    );
    assert.deepEqual(reopened, {
      status: "OPEN",
      settlement_status: null,
      closed_at: null,
      closing_cash: null,
      expected_cash: null,
      cash_difference: null,
      reopen_count: 1,
      reopen_reason: reason,
    });
    const { rows: [stock] } = await pool.query(
      "SELECT physical_stock FROM shift_stock WHERE id = $1",
      [stockId],
    );
    assert.equal(stock.physical_stock, null, "physical count must be redone");

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [shiftId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "SHIFT_REOPEN");
    assert.equal(audits[0].reason, reason);
    assert.equal(audits[0].before.status, "CLOSED");
    assert.equal(audits[0].before.stock[0].physicalStock, 10);
    assert.equal(audits[0].after.status, "OPEN");

    assert.equal(
      (await reopen(shiftId, { reason }, admin)).status,
      409,
      "reopening twice is rejected",
    );

    // Setelah reopen, staff bisa menambah transaksi lalu menutup ulang.
    const sale = await fetch(`${base}/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        items: [{ shiftStockId: stockId, quantity: 2 }],
        paymentMethod: "CASH",
        cashReceived: 10_000,
      }),
    });
    assert.equal(sale.status, 201);

    const close = await fetch(`${base}/api/shifts/${shiftId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        closingCash: 110_000,
        stockCounts: [{ shiftStockId: stockId, physicalStock: 8 }],
      }),
    });
    assert.equal(close.status, 200);
    const closed = await close.json();
    assert.equal(closed.totalSales, 10_000);
    assert.equal(closed.expectedCash, 110_000);

    const { rows: [reclosed] } = await pool.query(
      "SELECT status, total_sales, reopen_count FROM shifts WHERE id = $1",
      [shiftId],
    );
    assert.deepEqual(reclosed, {
      status: "CLOSED",
      total_sales: 10_000,
      reopen_count: 1,
    });

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    const html = await auditPage.text();
    assert.ok(html.includes("Buka kembali shift"));
    assert.ok(html.includes(reason));
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
