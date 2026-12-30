// Run against a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/shift-expenses.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { calculateExpectedCash } from "../src/lib/shift-cash";
import { listExpenseApprovals } from "../src/queries/expenses";
import { expenseReviewSchema, shiftExpenseSchema } from "../src/lib/validation";

test("cash subtracts expenses while preserving sales and cash differences", () => {
  assert.equal(calculateExpectedCash(100_000, 50_000, 25_000), 125_000);
  assert.equal(calculateExpectedCash(100_000, 50_000, 0), 150_000);
  assert.equal(calculateExpectedCash(100_000, 0, 100_000), 0);
  assert.equal(120_000 - calculateExpectedCash(100_000, 50_000, 25_000), -5_000);
  const categoryId = randomUUID();
  for (const amount of [0, -1, 1.5, 500_000_001]) {
    assert.equal(shiftExpenseSchema.safeParse({ categoryId, description: "Es", amount }).success, false);
  }
  assert.equal(shiftExpenseSchema.safeParse({ categoryId, description: " ", amount: 1 }).success, false);
  assert.equal(shiftExpenseSchema.safeParse({ description: "Es", amount: 1 }).success, false, "category required");
  assert.equal(shiftExpenseSchema.safeParse({ categoryId, description: "Es", amount: 1 }).success, true);
  assert.equal(expenseReviewSchema.safeParse({ decision: "APPROVED" }).success, true);
  assert.equal(expenseReviewSchema.safeParse({ decision: "REJECTED" }).success, false, "reject needs a reason");
  assert.equal(expenseReviewSchema.safeParse({ decision: "REJECTED", note: "Tanpa bukti" }).success, true);
});

test("expenses persist, enforce ownership and update the final shift cash", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost", "Use the local test database");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const otherId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const categoryId = randomUUID();
  const inactiveCategoryId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 }).setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m").sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }
  async function review(expenseId: string, body: unknown, auth: string) {
    return fetch(`${base}/api/admin/expenses/${expenseId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify(body),
    });
  }
  async function post(path: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/shifts/${shiftId}/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(auth ? { Cookie: auth } : {}) },
      body: JSON.stringify(body),
    });
  }
  try {
    for (const [id, role] of [[staffId, "STAFF_PENJUALAN"], [otherId, "STAFF_PENJUALAN"], [adminId, "ADMIN"]]) {
      await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Expense test', $1::text, 'unused', $2)", [id, role]);
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [branchId]);
    await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1, $2, $3, 100000)", [shiftId, staffId, branchId]);
    await pool.query("INSERT INTO expense_categories (id, name, is_active, max_amount) VALUES ($1::uuid, $1::text, true, 10000), ($2::uuid, $2::text, false, null)", [categoryId, inactiveCategoryId]);
    const owner = await cookie(staffId);
    const admin = await cookie(adminId);
    const expense = { categoryId, description: "Beli es batu", amount: 20_000 };
    assert.equal((await post("expenses", expense)).status, 401);
    assert.equal((await post("expenses", expense, await cookie(adminId))).status, 403);
    assert.equal((await post("expenses", expense, await cookie(otherId))).status, 409);
    assert.equal((await post("expenses", { ...expense, amount: -1 }, owner)).status, 400);
    assert.equal((await post("expenses", { ...expense, categoryId: inactiveCategoryId }, owner)).status, 400);
    const overLimit = await post("expenses", expense, owner);
    assert.equal(overLimit.status, 400, "expense above the category limit needs a reason");
    assert.ok((await overLimit.json()).fields?.limitReason);
    const created: {
      id: string;
      status: string;
      categoryName: string;
      isAboveLimit: boolean;
      limitReason: string | null;
    }[] = [];
    const first = await post(
      "expenses",
      { ...expense, limitReason: "Stok es habis mendadak" },
      owner,
    );
    assert.equal(first.status, 201);
    created.push((await first.json()).expense);
    for (const amount of [5_000]) {
      const response = await post("expenses", { ...expense, amount }, owner);
      assert.equal(response.status, 201);
      created.push((await response.json()).expense);
    }
    assert.ok(created.every((row) => row.status === "PENDING" && row.categoryName === categoryId));
    const [big, small] = created;
    assert.equal(big.isAboveLimit, true);
    assert.equal(big.limitReason, "Stok es habis mendadak");
    assert.equal(small.isAboveLimit, false);
    assert.equal(small.limitReason, null);
    assert.equal((await review(big.id, { decision: "APPROVED" }, owner)).status, 403);
    assert.equal((await review(big.id, { decision: "REJECTED" }, admin)).status, 400);
    assert.equal((await review(big.id, { decision: "APPROVED" }, admin)).status, 200);
    assert.equal((await review(big.id, { decision: "REJECTED", note: "x" }, admin)).status, 409, "decision is final");
    for (const method of ["CASH", "QRIS"]) {
      await pool.query("INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received, qris_status) VALUES ($1, $2, $3, $4, $5, 50000, 50000, $6)", [shiftId, staffId, branchId, randomUUID(), method, method === "QRIS" ? "PENDING" : null]);
    }
    const home = (await (await fetch(`${base}/dashboard`, { headers: { Cookie: owner } })).text()).replaceAll("&nbsp;", " ").replaceAll("\u00a0", " ").replaceAll("<!-- -->", "");
    assert.match(home, />QRIS<\/dt><dd[^>]*>Rp 50\.000</, "QRIS di beranda");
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
    // Ditolak setelah tutup: snapshot shift tetap, selisih final jadi -10.000.
    assert.equal((await review(small.id, { decision: "REJECTED", note: "Tanpa bukti" }, admin)).status, 200);
    const { rows: [after] } = await pool.query("SELECT expected_cash, cash_difference FROM shifts WHERE id = $1", [shiftId]);
    assert.deepEqual(after, { expected_cash: 125_000, cash_difference: -5_000 });
    const { rows: [reviewed] } = await pool.query("SELECT status, review_note, reviewed_by_id FROM shift_expenses WHERE id = $1", [small.id]);
    assert.deepEqual(reviewed, { status: "REJECTED", review_note: "Tanpa bukti", reviewed_by_id: adminId });
    const { rows: [qrisRow] } = await pool.query("SELECT id FROM transactions WHERE shift_id = $1 AND payment_method = 'QRIS'", [shiftId]);
    assert.equal((await fetch(`${base}/api/admin/transactions/${qrisRow.id}/qris`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ decision: "VERIFIED", reference: "RRN-123" }),
    })).status, 200);
    const detail = await fetch(`${base}/shifts/${shiftId}`, { headers: { Cookie: owner } });
    const html = await detail.text();
    assert.equal(detail.status, 200);
    assert.ok(html.includes("Beli es batu"));
    assert.ok(html.includes("Pengeluaran tunai"));
    assert.ok(html.includes("Ada pengeluaran yang ditolak"));
    // Laporan tutup shift terkunci: tetap selisih -5.000 seperti saat ditutup.
    const report = (await (await fetch(`${base}/shift/selesai/${shiftId}`, { headers: { Cookie: owner } })).text()).replaceAll("&nbsp;", " ").replaceAll("\u00a0", " ").replaceAll("<!-- -->", "");
    assert.ok(report.includes("125.000"), "uang yang harus ada tidak berubah");
    assert.ok(!report.includes("130.000"));
    assert.match(report, /Penjualan QRIS \(masuk rekening\)<\/span><span[^>]*>Rp 50\.000</);
    assert.ok(report.includes("ditolak admin setelah shift ditutup"));
    assert.equal((await fetch(`${base}/api/admin/shifts/${shiftId}/settlement`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ actualSettlement: 120_000, note: "Kurang Rp 10.000 dari pengeluaran ditolak" }),
    })).status, 200);
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM expense_categories WHERE id = ANY($1::uuid[])", [[categoryId, inactiveCategoryId]]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[staffId, otherId, adminId]]);
    await pool.end();
  }
});

test("pengeluaran melebihi uang laci harus dipastikan dan tidak bisa disetujui massal", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost", "Use the local test database");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staffId, adminId, branchId, shiftId, categoryId] = Array.from({ length: 5 }, () => randomUUID());
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
  async function call(userId: string, path: string, body: unknown, method = "POST") {
    const jwt = await new SignJWT({ sub: userId, ver: 0 }).setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m").sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return fetch(`${base}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: `cibom_session=${jwt}` },
      body: JSON.stringify(body),
    });
  }
  try {
    for (const [id, role] of [[staffId, "STAFF_PENJUALAN"], [adminId, "ADMIN"]]) {
      await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Expense test', $1::text, 'unused', $2)", [id, role]);
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [branchId]);
    await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1, $2, $3, 0)", [shiftId, staffId, branchId]);
    await pool.query("INSERT INTO expense_categories (id, name, max_amount) VALUES ($1::uuid, $1::text, 1000000)", [categoryId]);
    // Campur: hanya bagian tunai (20.000) yang masuk laci. Uang laci = 417.000.
    await pool.query("INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received) VALUES ($1, $2, $3, $4, 'CASH', 397000, 397000)", [shiftId, staffId, branchId, randomUUID()]);
    await pool.query("INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, split_cash_amount, cash_received, qris_status) VALUES ($1, $2, $3, $4, 'QRIS', 500000, 20000, 500000, 'PENDING')", [shiftId, staffId, branchId, randomUUID()]);
    const add = (amount: number, extra = {}) =>
      call(staffId, `/api/shifts/${shiftId}/expenses`, { categoryId, description: "Beli tabung gas", amount, ...extra });
    const idOf = async (response: Response) => (await response.json()).expense.id as string;
    const bulk = async (ids: string[], decision: string) =>
      (await (await call(adminId, "/api/admin/expenses/bulk", { ids, decision, note: "Tes" })).json()) as { succeeded: string[]; failed: unknown[] };

    const typo = await add(700_000);
    assert.equal(typo.status, 400);
    assert.ok((await typo.json()).fields?.confirmOverCash);
    const exact = await add(417_000);
    assert.equal(exact.status, 201, "tepat sebesar uang laci tetap boleh");
    const exactId = await idOf(exact);
    assert.equal((await bulk([exactId], "APPROVED")).succeeded.length, 1);

    const small = await add(5_000);
    assert.equal(small.status, 201, "belanja kecil tidak ditanya");
    assert.equal((await bulk([await idOf(small)], "APPROVED")).succeeded.length, 1);

    const over = await add(100_000, { confirmOverCash: true });
    assert.equal(over.status, 201, "boleh setelah dipastikan");
    const overId = await idOf(over);
    const { rows } = await listExpenseApprovals("PENDING", { q: categoryId, sort: "createdAt", dir: "asc", pageSize: 10, offset: 0 });
    assert.deepEqual(rows.map((row) => row.overCash), [true]);
    const blocked = await bulk([overId], "APPROVED");
    assert.deepEqual([blocked.succeeded.length, blocked.failed.length], [0, 1]);
    assert.equal((await call(adminId, `/api/admin/expenses/${overId}`, { decision: "APPROVED" }, "PATCH")).status, 200, "satu per satu tetap bisa");
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [categoryId]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [[staffId, adminId]]);
    await pool.end();
  }
});

test("persetujuan menandai bahan yang juga dikirim gudang", async () => {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staffId, branchId, shiftId, categoryId, materialId, requestId] = Array.from({ length: 6 }, () => randomUUID());
  // Kata unik supaya tidak cocok dengan bahan contoh.
  const word = `plastik${randomUUID().slice(0, 6)}`;
  try {
    await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Expense test', $1::text, 'unused', 'STAFF_PENJUALAN')", [staffId]);
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [branchId]);
    await pool.query("INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1, $2, $3, 0)", [shiftId, staffId, branchId]);
    await pool.query("INSERT INTO expense_categories (id, name) VALUES ($1::uuid, $1::text)", [categoryId]);
    await pool.query("INSERT INTO raw_materials (id, name, category, purchase_unit, usage_unit, conversion_factor) VALUES ($1, $2, 'PACKAGING', 'pack', 'pcs', 50)", [materialId, `${word} besar`]);
    await pool.query("INSERT INTO outlet_requests (id, branch_id, needed_date, status, handled_at) VALUES ($1, $2, current_date, 'SENT', now() - interval '3 hours')", [requestId, branchId]);
    await pool.query("INSERT INTO outlet_request_items (request_id, raw_material_id, requested_qty, sent_qty) VALUES ($1, $2, 50, 50)", [requestId, materialId]);
    for (const description of [`Beli ${word} 1 pack`, "Parkir motor"]) {
      await pool.query("INSERT INTO shift_expenses (shift_id, created_by_id, category_id, description, amount) VALUES ($1, $2, $3, $4, 5000)", [shiftId, staffId, categoryId, description]);
    }
    const { rows } = await listExpenseApprovals("PENDING", { q: categoryId, sort: "createdAt", dir: "asc", pageSize: 10, offset: 0 });
    const flags = Object.fromEntries(rows.map((row) => [row.description, row.alsoDelivered]));
    assert.deepEqual(flags, { [`Beli ${word} 1 pack`]: `${word} besar`, "Parkir motor": null });
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM outlet_request_items WHERE request_id = $1", [requestId]);
    await pool.query("DELETE FROM outlet_requests WHERE id = $1", [requestId]);
    await pool.query("DELETE FROM raw_materials WHERE id = $1", [materialId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [categoryId]);
    await pool.query("DELETE FROM users WHERE id = $1", [staffId]);
    await pool.end();
  }
});
