// Run against a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/shift-expenses.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { calculateExpectedCash } from "../src/lib/shift-cash";
import { shiftExpenseSchema } from "../src/lib/validation";

test("cash subtracts expenses while preserving sales and cash differences", () => {
  assert.equal(calculateExpectedCash(100_000, 50_000, 25_000), 125_000);
  assert.equal(calculateExpectedCash(100_000, 50_000, 0), 150_000);
  assert.equal(calculateExpectedCash(100_000, 0, 100_000), 0);
  assert.equal(120_000 - calculateExpectedCash(100_000, 50_000, 25_000), -5_000);
  for (const amount of [0, -1, 1.5, 500_000_001]) {
    assert.equal(shiftExpenseSchema.safeParse({ description: "Es", amount }).success, false);
  }
  assert.equal(shiftExpenseSchema.safeParse({ description: " ", amount: 1 }).success, false);
});

test("expenses persist, enforce ownership and update the final shift cash", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost", "Use the local test database");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const otherId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id }).setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m").sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }
  async function post(path: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/shifts/${shiftId}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(auth ? { Cookie: auth } : {}) },
      body: JSON.stringify(body),
    });
  }
  try {
    for (const [id, role] of [[staffId, "STAFF"], [otherId, "STAFF"], [adminId, "ADMIN"]]) {
      await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Expense test', $1::text, 'unused', $2)", [id, role]);
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [branchId]);
    await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1, $2, $3, 100000)", [shiftId, staffId, branchId]);
    const owner = await cookie(staffId);
    const expense = { description: "Beli es batu", amount: 20_000 };
    assert.equal((await post("expenses", expense)).status, 401);
    assert.equal((await post("expenses", expense, await cookie(adminId))).status, 403);
    assert.equal((await post("expenses", expense, await cookie(otherId))).status, 409);
    assert.equal((await post("expenses", { ...expense, amount: -1 }, owner)).status, 400);
    for (const amount of [20_000, 5_000]) {
      const response = await post("expenses", { ...expense, amount }, owner);
      assert.equal(response.status, 201, await response.text());
    }
    for (const method of ["CASH", "QRIS"]) {
      await pool.query("INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received) VALUES ($1, $2, $3, $4, $5, 50000, 50000)", [shiftId, staffId, branchId, randomUUID(), method]);
    }
    const response = await post("close", { closingCash: 120_000 }, owner);
    assert.equal(response.status, 200);
    const closed = await response.json();
    assert.equal(closed.totalExpenses, 25_000);
    assert.equal(closed.totalSales, 100_000);
    assert.equal(closed.expectedCash, 125_000);
    assert.equal(closed.cashDifference, -5_000);
    assert.equal((await post("expenses", expense, owner)).status, 409);
    const { rows: [saved] } = await pool.query("SELECT expected_cash, cash_difference, total_sales FROM shifts WHERE id = $1", [shiftId]);
    assert.deepEqual(saved, { expected_cash: 125_000, cash_difference: -5_000, total_sales: 100_000 });
    const detail = await fetch(`${base}/shifts/${shiftId}`, { headers: { Cookie: owner } });
    const html = await detail.text();
    assert.equal(detail.status, 200);
    assert.ok(html.includes("Beli es batu"));
    assert.ok(html.includes("Pengeluaran tunai"));
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[staffId, otherId, adminId]]);
    await pool.end();
  }
});
