// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/reversal-invariants.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import { calculateExpectedCash } from "../src/lib/shift-cash";
import { getShiftTotals } from "../src/queries/shifts";
import { buildReportCsv, getReportData } from "../src/services/reports";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

test("reports and CSV exclude void sales and cancelled/rejected expenses", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const approvedExpenseId = randomUUID();
  const cancelledExpenseId = randomUUID();
  const rejectedExpenseId = randomUUID();

  async function sale(quantity: number, auth: string) {
    return fetch(`${base}/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify({
        items: [{ shiftStockId: stockId, quantity }],
        paymentMethod: "CASH",
        cashReceived: 5_000 * quantity,
      }),
    });
  }

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Invariant QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Invariant QA')", [
      branchId,
    ]);
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock)
       VALUES ($1,$2,'Produk Invariant QA','Snack',5000,10)`,
      [stockId, shiftId],
    );
    await pool.query(
      `INSERT INTO shift_expenses (id, shift_id, description, amount)
       VALUES ($1,$2,'Beli es QA',5000),
              ($3,$2,'Batal QA',7000),
              ($4,$2,'Tolak QA',9000)`,
      [approvedExpenseId, shiftId, cancelledExpenseId, rejectedExpenseId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);

    const saleAResponse = await sale(2, staff);
    assert.equal(saleAResponse.status, 201);
    const saleA = (await saleAResponse.json()).transaction as {
      id: string;
      invoiceNumber: string;
    };

    const saleBResponse = await sale(4, staff);
    assert.equal(saleBResponse.status, 201);
    const saleB = (await saleBResponse.json()).transaction as {
      id: string;
      invoiceNumber: string;
    };

    const review = (id: string, body: unknown) =>
      fetch(`${base}/api/admin/expenses/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify(body),
      });
    assert.equal(
      (await review(approvedExpenseId, { decision: "APPROVED", note: "Sesuai" }))
        .status,
      200,
    );
    assert.equal(
      (await review(rejectedExpenseId, { decision: "REJECTED", note: "Tidak sah" }))
        .status,
      200,
    );

    const cancel = await fetch(
      `${base}/api/admin/expenses/${cancelledExpenseId}/cancel`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ reason: "Salah input nominal pengeluaran" }),
      },
    );
    assert.equal(cancel.status, 200);

    const voidSale = await fetch(
      `${base}/api/admin/transactions/${saleB.id}/void`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ reason: "Salah input jumlah produk" }),
      },
    );
    assert.equal(voidSale.status, 200);

    const close = await fetch(`${base}/api/shifts/${shiftId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        closingCash: 105_000,
        stockCounts: [{ shiftStockId: stockId, physicalStock: 8 }],
      }),
    });
    assert.equal(close.status, 200);

    const today = jakartaDateKey();
    const filters = { fromKey: today, toKey: today, branchId };

    const totals = await getShiftTotals(shiftId);
    assert.equal(totals.totalSales, 10_000, "only the completed sale counts");
    assert.equal(totals.totalTransactions, 1);
    assert.equal(totals.totalItemsSold, 2);
    assert.equal(totals.totalExpenses, 5_000, "cancelled/rejected expenses are excluded");
    assert.equal(totals.approvedExpenses, 5_000);
    assert.equal(totals.pendingExpenses, 0);

    const report = await getReportData(filters);
    assert.equal(report.metrics.totalSales, 10_000);
    assert.equal(report.metrics.totalExpenses, 5_000);
    assert.equal(report.metrics.netSales, 5_000);
    assert.equal(report.metrics.totalTransactions, 1);

    const financeCsv = await buildReportCsv("keuangan", filters);
    assert.ok(financeCsv.content.includes(saleA.invoiceNumber));
    assert.ok(!financeCsv.content.includes(saleB.invoiceNumber), "void sale is not exported");
    assert.ok(financeCsv.content.includes("Beli es QA"));
    assert.ok(!financeCsv.content.includes("Batal QA"), "cancelled expense is not exported");
    assert.ok(!financeCsv.content.includes("Tolak QA"), "rejected expense is not exported");

    const transactionCsv = await buildReportCsv("transaksi", filters);
    assert.ok(transactionCsv.content.includes(saleA.invoiceNumber));
    assert.ok(!transactionCsv.content.includes(saleB.invoiceNumber));

    const { rows: audits } = await pool.query(
      `SELECT action, count(*)::int AS count
         FROM audit_logs
        WHERE entity_id = ANY($1::text[])
        GROUP BY action`,
      [[saleB.id, cancelledExpenseId]],
    );
    const auditByAction = new Map(
      audits.map((row) => [row.action as string, row.count as number]),
    );
    assert.equal(auditByAction.get("SALE_VOID"), 1);
    assert.equal(auditByAction.get("EXPENSE_CANCEL"), 1);
  } finally {
    await pool.query(
      `DELETE FROM audit_logs
        WHERE entity_id = ANY($1::text[])
           OR entity_id IN (SELECT id::text FROM transactions WHERE shift_id = $2)`,
      [[shiftId, approvedExpenseId, cancelledExpenseId, rejectedExpenseId], shiftId],
    );
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});

test("final obligation stays consistent across void, shift reopen, and settlement reopen", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const expenseId = randomUUID();
  const reason = "Koreksi uji invariant kewajiban setor";

  async function sale(quantity: number, auth: string) {
    return fetch(`${base}/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify({
        items: [{ shiftStockId: stockId, quantity }],
        paymentMethod: "CASH",
        cashReceived: 5_000 * quantity,
      }),
    });
  }
  async function patch(path: string, body: unknown, auth: string) {
    return fetch(`${base}${path}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify(body),
    });
  }
  async function close(closingCash: number, physicalStock: number, auth: string) {
    return fetch(`${base}/api/shifts/${shiftId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify({
        closingCash,
        stockCounts: [{ shiftStockId: stockId, physicalStock }],
      }),
    });
  }

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Obligation QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Obligation QA')", [
      branchId,
    ]);
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock)
       VALUES ($1,$2,'Produk Obligation QA','Snack',5000,10)`,
      [stockId, shiftId],
    );
    await pool.query(
      `INSERT INTO shift_expenses (id, shift_id, description, amount)
       VALUES ($1,$2,'Beli es QA',5000)`,
      [expenseId, shiftId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);

    const firstSaleResponse = await sale(2, staff);
    assert.equal(firstSaleResponse.status, 201);
    const firstSale = (await firstSaleResponse.json()).transaction as {
      id: string;
    };

    assert.equal(
      (
        await patch(
          `/api/admin/expenses/${expenseId}`,
          { decision: "APPROVED", note: "Sesuai" },
          admin,
        )
      ).status,
      200,
    );

    // Tutup pertama: modal 100k + tunai 10k − pengeluaran 5k = 105k.
    assert.equal((await close(105_000, 8, staff)).status, 200);

    // R03: buka shift lalu void penjualan yang salah.
    assert.equal(
      (await patch(`/api/admin/shifts/${shiftId}/reopen`, { reason }, admin))
        .status,
      200,
    );
    assert.equal(
      (
        await patch(
          `/api/admin/transactions/${firstSale.id}/void`,
          { reason },
          admin,
        )
      ).status,
      200,
    );

    // Setelah void, stok kembali 10 dan penjualan baru 1 item.
    const secondSaleResponse = await sale(1, staff);
    assert.equal(secondSaleResponse.status, 201);
    assert.equal((await close(100_000, 9, staff)).status, 200);

    const verified = await patch(
      `/api/admin/shifts/${shiftId}/settlement`,
      { actualSettlement: 100_000 },
      admin,
    );
    assert.equal(verified.status, 200);

    let totals = await getShiftTotals(shiftId);
    assert.equal(totals.totalCashSales, 5_000);
    assert.equal(totals.approvedExpenses, 5_000);
    assert.equal(
      calculateExpectedCash(100_000, totals.totalCashSales, totals.approvedExpenses),
      100_000,
    );

    // R06 lalu R04: buka setoran, buka keputusan pengeluaran, lalu tolak.
    assert.equal(
      (
        await patch(
          `/api/admin/shifts/${shiftId}/settlement/reopen`,
          { reason },
          admin,
        )
      ).status,
      200,
    );
    assert.equal(
      (
        await patch(`/api/admin/expenses/${expenseId}/reopen`, { reason }, admin)
      ).status,
      200,
    );
    assert.equal(
      (
        await patch(
          `/api/admin/expenses/${expenseId}`,
          { decision: "REJECTED", note: "Bukti tidak sah" },
          admin,
        )
      ).status,
      200,
    );

    totals = await getShiftTotals(shiftId);
    const finalObligation =
      calculateExpectedCash(
        100_000,
        totals.totalCashSales,
        totals.approvedExpenses,
      ) + totals.disputedQrisSales;
    assert.equal(totals.approvedExpenses, 0);
    assert.equal(finalObligation, 105_000, "rejected expense must be repaid");

    const reverified = await patch(
      `/api/admin/shifts/${shiftId}/settlement`,
      { actualSettlement: 100_000, note: "Kurang Rp 5.000" },
      admin,
    );
    assert.equal(reverified.status, 200);

    const { rows: [shift] } = await pool.query(
      `SELECT status, settlement_status, actual_settlement, settlement_reopen_count,
              reopen_count
         FROM shifts WHERE id = $1`,
      [shiftId],
    );
    assert.deepEqual(shift, {
      status: "CLOSED",
      settlement_status: "VERIFIED",
      actual_settlement: 100_000,
      settlement_reopen_count: 1,
      reopen_count: 1,
    });

    const { rows: audits } = await pool.query(
      `SELECT action, count(*)::int AS count
         FROM audit_logs
        WHERE entity_id = ANY($1::text[])
        GROUP BY action`,
      [[shiftId, firstSale.id, expenseId]],
    );
    const auditByAction = new Map(
      audits.map((row) => [row.action as string, row.count as number]),
    );
    assert.equal(auditByAction.get("SHIFT_REOPEN"), 1);
    assert.equal(auditByAction.get("SALE_VOID"), 1);
    assert.equal(auditByAction.get("SETTLEMENT_REOPEN"), 1);
    assert.equal(auditByAction.get("EXPENSE_REVIEW_REOPEN"), 1);
  } finally {
    await pool.query(
      `DELETE FROM audit_logs
        WHERE entity_id = ANY($1::text[])
           OR entity_id IN (SELECT id::text FROM transactions WHERE shift_id = $2)`,
      [[shiftId, expenseId], shiftId],
    );
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
