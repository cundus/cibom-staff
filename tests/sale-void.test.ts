// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/sale-void.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import { getShiftTotals } from "../src/queries/shifts";
import { buildReportCsv, getReportData } from "../src/services/reports";

test("admin can void a sale, restore stock, and exclude it from reports", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }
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
  async function voidSale(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/transactions/${id}/void`, {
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
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Void QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Void QA')", [
      branchId,
    ]);
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock)
       VALUES ($1,$2,'Produk Void QA','Snack',5000,10)`,
      [stockId, shiftId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Salah input produk dan jumlah";

    const firstSale = await sale(2, staff);
    assert.equal(firstSale.status, 201);
    const first = (await firstSale.json()).transaction as {
      id: string;
      invoiceNumber: string;
    };

    const { rows: [completed] } = await pool.query(
      "SELECT status FROM transactions WHERE id = $1",
      [first.id],
    );
    assert.equal(completed.status, "COMPLETED");

    assert.equal((await voidSale(first.id, { reason })).status, 401);
    assert.equal((await voidSale(first.id, { reason }, staff)).status, 403);
    assert.equal(
      (await voidSale(first.id, { reason: "pendek" }, admin)).status,
      400,
    );

    const voided = await voidSale(first.id, { reason }, admin);
    assert.equal(voided.status, 200);
    assert.equal((await voided.json()).transaction.status, "VOID");

    const { rows: [afterVoid] } = await pool.query(
      "SELECT status, voided_at, voided_by_id, void_reason FROM transactions WHERE id = $1",
      [first.id],
    );
    assert.equal(afterVoid.status, "VOID");
    assert.equal(afterVoid.voided_by_id, adminId);
    assert.equal(afterVoid.void_reason, reason);
    assert.ok(afterVoid.voided_at);

    const totals = await getShiftTotals(shiftId);
    assert.equal(totals.totalSales, 0);
    assert.equal(totals.totalTransactions, 0);
    assert.equal(totals.totalItemsSold, 0);

    const { rows: [stock] } = await pool.query(
      "SELECT sold_qty FROM shift_stock WHERE id = $1",
      [stockId],
    );
    assert.equal(stock.sold_qty, 0, "sold quantity is restored");

    assert.equal(
      (await voidSale(first.id, { reason }, admin)).status,
      409,
      "voiding twice is rejected",
    );

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [first.id],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "SALE_VOID");
    assert.equal(audits[0].reason, reason);
    assert.equal(audits[0].before.total, 10_000);
    assert.equal(audits[0].before.items[0].quantity, 2);
    assert.equal(audits[0].after.status, "VOID");

    // Transaksi kedua tetap dihitung di laporan, transaksi pertama tidak.
    const secondSale = await sale(1, staff);
    assert.equal(secondSale.status, 201);
    const second = (await secondSale.json()).transaction as {
      id: string;
      invoiceNumber: string;
    };

    const today = jakartaDateKey();
    const report = await getReportData({
      fromKey: today,
      toKey: today,
      branchId,
    });
    assert.equal(report.metrics.totalSales, 5_000);
    assert.equal(report.metrics.totalTransactions, 1);
    assert.ok(!JSON.stringify(report).includes(first.invoiceNumber));

    const csv = await buildReportCsv("transaksi", {
      fromKey: today,
      toKey: today,
      branchId,
    });
    assert.ok(!csv.content.includes(first.invoiceNumber));

    const detail = await fetch(
      `${base}/admin/laporan/transaksi/${first.id}`,
      { headers: { Cookie: admin } },
    );
    assert.equal(detail.status, 200);
    const html = await detail.text();
    assert.ok(html.includes("Dibatalkan"));
    assert.ok(html.includes(reason));

    // Setelah shift tutup, transaksi tidak bisa di-void tanpa reopen.
    const close = await fetch(`${base}/api/shifts/${shiftId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        closingCash: 105_000,
        stockCounts: [{ shiftStockId: stockId, physicalStock: 9 }],
      }),
    });
    assert.equal(close.status, 200);
    assert.equal(
      (await voidSale(second.id, { reason }, admin)).status,
      409,
      "closed shift must be reopened first",
    );

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    assert.ok((await auditPage.text()).includes("Batalkan transaksi"));
  } finally {
    const { rows: transactionRows } = await pool.query(
      "SELECT id FROM transactions WHERE shift_id = $1",
      [shiftId],
    );
    const transactionIds = transactionRows.map((row) => row.id);
    if (transactionIds.length > 0) {
      await pool.query(
        "DELETE FROM audit_logs WHERE entity_type = 'TRANSACTION' AND entity_id = ANY($1::uuid[])",
        [transactionIds],
      );
    }
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
