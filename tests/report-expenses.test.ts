// Requires a local database and `pnpm dev`.
// node --env-file=.env --import tsx --test tests/report-expenses.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { SignJWT } from "jose";
import { pool } from "../src/db";
import { getReportData } from "../src/services/reports";

test("report and CSV include filtered expenses, negative results and overnight shifts", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const staff = randomUUID();
  const other = randomUUID();
  const admin = randomUUID();
  const branch = randomUUID();
  const expenseOnlyBranch = randomUUID();
  const overnightShift = randomUUID();
  const otherShift = randomUUID();
  const expenseOnlyShift = randomUUID();
  const shiftIds = [overnightShift, otherShift, expenseOnlyShift];
  const filters = { fromKey: "2026-11-09", toKey: "2026-11-09", staffId: staff };
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";
  async function auth(id: string) {
    const token = await new SignJWT({ sub: id, ver: 0 }).setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m").sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return { Cookie: `cibom_session=${token}` };
  }
  try {
    for (const [id, role] of [[staff, "STAFF_PENJUALAN"], [other, "STAFF_PENJUALAN"], [admin, "ADMIN"]]) {
      await pool.query("INSERT INTO users (id,name,username,password_hash,role) VALUES ($1::uuid,'Report QA',$1::text,'unused',$2)", [id, role]);
    }
    for (const id of [branch, expenseOnlyBranch]) {
      await pool.query("INSERT INTO branches (id,name) VALUES ($1::uuid,$1::text)", [id]);
    }
    for (const [id, staffId, branchId, status, openedAt] of [
      [overnightShift, staff, branch, "CLOSED", "2026-11-08T23:30:00+07:00"],
      [otherShift, other, branch, "OPEN", "2026-11-09T00:00:00+07:00"],
      [expenseOnlyShift, staff, expenseOnlyBranch, "OPEN", "2026-11-09T00:00:00+07:00"],
    ]) {
      await pool.query("INSERT INTO shifts (id,staff_id,branch_id,status,settlement_status,opening_cash,opened_at) VALUES ($1,$2,$3,$4,$5,100000,$6)", [id, staffId, branchId, status, status === "CLOSED" ? "PENDING" : null, openedAt]);
    }
    for (const [shiftId, staffId, method, amount] of [
      [overnightShift, staff, "CASH", 50_000],
      [overnightShift, staff, "QRIS", 40_000],
      [otherShift, other, "CASH", 10_000],
    ]) {
      await pool.query("INSERT INTO transactions (shift_id,staff_id,branch_id,invoice_number,payment_method,total,cash_received,qris_status,created_at) VALUES ($1,$2,$3,$4,$5,$6,$6,$7,'2026-11-09T01:00:00+07:00')", [shiftId, staffId, branch, randomUUID(), method, amount, method === "QRIS" ? "PENDING" : null]);
    }
    for (const [shiftId, amount, date] of [
      [overnightShift, 20_000, "2026-11-09T00:30:00+07:00"],
      [overnightShift, 5_000, "2026-11-09T23:59:59+07:00"],
      [overnightShift, 333_000, "2026-11-08T23:59:59+07:00"],
      [otherShift, 7_000, "2026-11-09T02:00:00+07:00"],
      [expenseOnlyShift, 12_000, "2026-11-09T03:00:00+07:00"],
    ]) {
      await pool.query("INSERT INTO shift_expenses (shift_id,description,amount,created_at) VALUES ($1,$2,$3,$4)", [shiftId, 'Es, plastik "QA"', amount, date]);
    }
    const report = await getReportData(filters);
    assert.equal(report.metrics.totalSales, 90_000);
    assert.equal(report.metrics.totalExpenses, 37_000);
    assert.equal(report.metrics.netSales, 53_000);
    assert.equal(report.expenses.length, 3);
    const onlyExpenses = report.branchRows.find((row) => row.branchId === expenseOnlyBranch)!;
    assert.equal(onlyExpenses.totalSales, 0);
    assert.equal(onlyExpenses.netSales, -12_000);
    const shift = report.shifts.find((row) => row.id === expenseOnlyShift)!;
    assert.equal(shift.totalExpenses, 12_000);
    assert.equal(shift.netSales, -12_000);

    const branchReport = await getReportData({ ...filters, branchId: branch });
    assert.equal(branchReport.metrics.totalExpenses, 25_000);
    assert.equal(branchReport.metrics.netSales, 65_000);
    const otherReport = await getReportData({ ...filters, staffId: other });
    assert.equal(otherReport.metrics.totalExpenses, 7_000);
    assert.equal(otherReport.metrics.netSales, 3_000);
    const empty = await getReportData({ ...filters, fromKey: "2026-11-10", toKey: "2026-11-10" });
    assert.equal(empty.metrics.totalExpenses, 0);
    assert.equal(empty.metrics.netSales, 0);

    const query = new URLSearchParams({ from: filters.fromKey, to: filters.toKey, staffId: staff });
    const exportUrl = `${base}/api/admin/reports/export?${query}`;
    assert.equal((await fetch(exportUrl)).status, 401);
    assert.equal((await fetch(exportUrl, { headers: await auth(staff) })).status, 403);
    const response = await fetch(exportUrl, { headers: await auth(admin) });
    assert.equal(response.status, 200);
    const csv = await response.text();
    assert.equal(csv.split('"PENJUALAN"').length - 1, 2);
    assert.equal(csv.split('"PENGELUARAN"').length - 1, 3);
    assert.ok(csv.includes('"Es, plastik ""QA"""'));
    assert.ok(csv.includes('"RINGKASAN","37000","53000"'));
    assert.ok(!csv.includes('"333000"'));
    assert.ok(!csv.includes('"7000"'));
    const page = await fetch(`${base}/admin/laporan?${query}`, { headers: await auth(admin) });
    assert.equal(page.status, 200);
    const html = await page.text();
    for (const label of ["Total pengeluaran", "Hasil setelah pengeluaran", "Rincian pengeluaran", "Rp 37.000", "Rp 53.000"]) {
      assert.ok(html.includes(label), label);
    }
  } finally {
    await pool.query("DELETE FROM shift_expenses WHERE shift_id=ANY($1::uuid[])", [shiftIds]);
    await pool.query("DELETE FROM transactions WHERE shift_id=ANY($1::uuid[])", [shiftIds]);
    await pool.query("DELETE FROM shifts WHERE id=ANY($1::uuid[])", [shiftIds]);
    await pool.query("DELETE FROM branches WHERE id=ANY($1::uuid[])", [[branch, expenseOnlyBranch]]);
    await pool.query("DELETE FROM users WHERE id=ANY($1::uuid[])", [[staff, other, admin]]);
    await pool.end();
  }
});
