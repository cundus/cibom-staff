// Run unit test anywhere: node --import tsx --test tests/idempotency.test.ts
// Integration tests need a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/idempotency.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { idempotencyKeySchema } from "../src/lib/validation";

test("idempotency key validation accepts UUIDs and rejects bad lengths", () => {
  const uuid = randomUUID();
  assert.equal(idempotencyKeySchema.safeParse(uuid).success, true);
  assert.equal(idempotencyKeySchema.safeParse("client-key-123").success, true);

  const parsed = idempotencyKeySchema.safeParse(`  ${uuid}  `);
  assert.equal(parsed.success, true, "surrounding whitespace is trimmed");
  if (parsed.success) assert.equal(parsed.data, uuid);

  assert.equal(idempotencyKeySchema.safeParse("short").success, false);
  assert.equal(idempotencyKeySchema.safeParse("x".repeat(129)).success, false);
  assert.equal(idempotencyKeySchema.safeParse("   ").success, false);
});

test("replayed sales and expenses return the original record", async () => {
  assert.equal(
    new URL(process.env.DATABASE_URL!).hostname,
    "localhost",
    "Use the local test database",
  );
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const categoryId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }

  async function post(
    path: string,
    body: unknown,
    auth: string,
    idempotencyKey?: string,
  ) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Cookie: auth,
    };
    if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
    return fetch(`${base}/api/shifts/${shiftId}/${path}`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  async function countRows(table: string) {
    const {
      rows: [row],
    } = await pool.query(
      `SELECT count(*)::int AS count FROM ${table} WHERE shift_id = $1`,
      [shiftId],
    );
    return row.count as number;
  }

  try {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Idempotency QA', $1::text, 'unused', 'STAFF_PENJUALAN')",
      [staffId],
    );
    await pool.query(
      "INSERT INTO branches (id, name) VALUES ($1::uuid, 'Idempotency QA')",
      [branchId],
    );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock)
       VALUES ($1,$2,'Produk QA','Snack',5000,10)`,
      [stockId, shiftId],
    );
    await pool.query(
      "INSERT INTO expense_categories (id, name, is_active, max_amount) VALUES ($1::uuid, 'Es QA', true, 100000)",
      [categoryId],
    );

    const staff = await cookie(staffId);

    // --- Sales: same key replays, distinct keys create distinct rows ---
    const saleBody = {
      items: [{ shiftStockId: stockId, quantity: 2 }],
      paymentMethod: "CASH",
      cashReceived: 10_000,
    };
    const saleKey = randomUUID();

    const firstSale = await post("transactions", saleBody, staff, saleKey);
    assert.equal(firstSale.status, 201);
    assert.equal(firstSale.headers.get("idempotency-replayed"), null);
    const firstSaleBody = await firstSale.json();
    assert.equal("replayed" in firstSaleBody, false, "internal flag is hidden");

    const replaySale = await post("transactions", saleBody, staff, saleKey);
    assert.equal(replaySale.status, 200, "replay answers 200 instead of 201");
    assert.equal(replaySale.headers.get("idempotency-replayed"), "true");
    const replaySaleBody = await replaySale.json();
    assert.equal(replaySaleBody.transaction.id, firstSaleBody.transaction.id);
    assert.equal(
      replaySaleBody.transaction.invoiceNumber,
      firstSaleBody.transaction.invoiceNumber,
    );
    assert.deepEqual(replaySaleBody.items, firstSaleBody.items);
    assert.equal("replayed" in replaySaleBody, false);

    assert.equal(await countRows("transactions"), 1, "no duplicate sale row");
    const {
      rows: [stockAfterReplay],
    } = await pool.query("SELECT sold_qty FROM shift_stock WHERE id = $1", [
      stockId,
    ]);
    assert.equal(stockAfterReplay.sold_qty, 2, "stock deducted once");

    const differentSale = await post(
      "transactions",
      {
        items: [{ shiftStockId: stockId, quantity: 1 }],
        paymentMethod: "CASH",
        cashReceived: 5_000,
      },
      staff,
      randomUUID(),
    );
    assert.equal(differentSale.status, 201);
    const differentSaleBody = await differentSale.json();
    assert.notEqual(
      differentSaleBody.transaction.id,
      firstSaleBody.transaction.id,
    );
    assert.equal(await countRows("transactions"), 2);
    const {
      rows: [stockAfterDistinct],
    } = await pool.query("SELECT sold_qty FROM shift_stock WHERE id = $1", [
      stockId,
    ]);
    assert.equal(stockAfterDistinct.sold_qty, 3);

    // --- Expenses: same key replays, distinct keys create distinct rows ---
    const expenseBody = {
      categoryId,
      description: "Beli es batu",
      amount: 5_000,
    };
    const expenseKey = randomUUID();

    const firstExpense = await post(
      "expenses",
      expenseBody,
      staff,
      expenseKey,
    );
    assert.equal(firstExpense.status, 201);
    const firstExpenseBody = await firstExpense.json();
    assert.equal(firstExpenseBody.expense.categoryName, "Es QA");

    const replayExpense = await post(
      "expenses",
      expenseBody,
      staff,
      expenseKey,
    );
    assert.equal(replayExpense.status, 200);
    assert.equal(replayExpense.headers.get("idempotency-replayed"), "true");
    const replayExpenseBody = await replayExpense.json();
    assert.equal(
      replayExpenseBody.expense.id,
      firstExpenseBody.expense.id,
    );
    assert.equal(replayExpenseBody.expense.categoryName, "Es QA");
    assert.equal("replayed" in replayExpenseBody, false);
    assert.equal(await countRows("shift_expenses"), 1);

    const differentExpense = await post(
      "expenses",
      { ...expenseBody, amount: 6_000 },
      staff,
      randomUUID(),
    );
    assert.equal(differentExpense.status, 201);
    assert.notEqual(
      (await differentExpense.json()).expense.id,
      firstExpenseBody.expense.id,
    );
    assert.equal(await countRows("shift_expenses"), 2);

    // --- Invalid keys are rejected; body fallback works ---
    const invalidKey = await post("expenses", expenseBody, staff, "short");
    assert.equal(invalidKey.status, 400);
    assert.equal(await countRows("shift_expenses"), 2);

    const bodyKey = randomUUID();
    const bodyKeyExpense = {
      ...expenseBody,
      amount: 7_000,
      idempotencyKey: bodyKey,
    };
    const viaBody = await post("expenses", bodyKeyExpense, staff);
    assert.equal(viaBody.status, 201);
    const viaBodyExpense = await viaBody.json();
    const viaBodyReplay = await post("expenses", bodyKeyExpense, staff);
    assert.equal(viaBodyReplay.status, 200);
    assert.equal(
      (await viaBodyReplay.json()).expense.id,
      viaBodyExpense.expense.id,
    );
    assert.equal(await countRows("shift_expenses"), 3);
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [
      shiftId,
    ]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [
      shiftId,
    ]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [
      categoryId,
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = $1", [staffId]);
    await pool.end();
  }
});
