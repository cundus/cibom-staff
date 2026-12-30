// Membutuhkan database lokal; tidak membutuhkan server.
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import {
  getProfitLossByBranch,
  getProfitLossNotes,
  getProfitLossSummary,
} from "../src/queries/finance";

test("uang kurang, barang rusak/hilang, dan biaya QRIS memotong laba; uang lebih tidak", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staff, branch, other, short, over, pending, category, material, sold] = Array.from({ length: 9 }, () => randomUUID());
  const day = "2025-03-10";
  const at = `${day}T10:00:00+07:00`;
  const shiftIds = [short, over, pending, sold];
  const shift = (id: string, status: string, actual: number | null, branchId = branch) =>
    pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, status, opening_cash, opened_at, closed_at, closing_cash, expected_cash, cash_difference, settlement_status, actual_settlement, settled_at) VALUES ($1, $2, $3, 'CLOSED', 10000, $4, $4, 0, 0, 0, $5::settlement_status, $6, case when $5::text = 'VERIFIED' then $4::timestamptz end)",
      [id, staff, branchId, at, status, actual],
    );
  const sale = (id: string, method: string, total: number, fee: number, qris: string | null, branchId = branch) =>
    pool.query(
      "INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received, payment_fee_amount, qris_status, qris_reviewed_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $6, $7, $8::qris_status, case when $8::text is not null then now() end, $9)",
      [id, staff, branchId, randomUUID(), method, total, fee, qris, at],
    );
  const expense = (id: string, amount: number, status: string) =>
    pool.query(
      "INSERT INTO shift_expenses (shift_id, category_id, description, amount, status, reviewed_at, created_at) VALUES ($1, $2, 'uji', $3, $4::expense_status, case when $4::text <> 'PENDING' then now() end, $5)",
      [id, category, amount, status, at],
    );
  try {
    await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'ZZ', $1::text, 'unused', 'STAFF_PENJUALAN')", [staff]);
    for (const id of [branch, other]) await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [id]);
    await pool.query("INSERT INTO expense_categories (id, name) VALUES ($1::uuid, $1::text)", [category]);

    // Wajib setor 10.000 + 100.000 + QRIS bermasalah 5.000 - 20.000 disetujui
    // = 95.000 (yang ditolak 3.000 tetap harus disetor); diterima 80.000.
    await shift(short, "VERIFIED", 80_000);
    await sale(short, "CASH", 100_000, 0, null);
    await sale(short, "QRIS", 50_000, 350, "VERIFIED");
    await sale(short, "QRIS", 5_000, 0, "DISPUTED");
    await expense(short, 20_000, "APPROVED");
    await expense(short, 3_000, "REJECTED");
    // Rusak 2 (4.000); kurang 3 di satu menu, lebih 1 di menu lain (bersih 4.000).
    for (const [name, sold, physical, waste] of [["Cimol", 4, 1, 2], ["Basreng", 5, 6, 0]] as const) {
      await pool.query(
        "INSERT INTO shift_stock (shift_id, product_name, opening_stock, sold_qty, physical_stock, waste_qty, unit_hpp, unit_price) VALUES ($1, $2, 10, $3, $4, $5, 2000, 6000)",
        [short, name, sold, physical, waste],
      );
    }
    await shift(over, "VERIFIED", 1_400_000);
    // Belum diverifikasi: uangnya belum boleh dianggap hilang.
    await shift(pending, "PENDING", null);
    await expense(pending, 7_000, "PENDING");

    const filters = { fromKey: day, toKey: day, branchId: branch };
    const summary = await getProfitLossSummary(filters);
    assert.deepEqual(
      [summary.omzet, summary.shiftExpenses, summary.cashShortage, summary.cashShortageCount],
      [155_000, 20_000, 15_000, 1],
    );
    assert.deepEqual([summary.cashOverage, summary.cashOverageCount], [1_390_000, 1]);
    assert.deepEqual([summary.wasteQty, summary.wasteCost], [2, 4_000]);
    assert.deepEqual([summary.missingStockQty, summary.missingStockCost], [2, 4_000]);
    assert.equal(summary.paymentFees, 350);
    assert.deepEqual([summary.unverifiedShiftCount, summary.pendingExpenses], [1, 7_000]);
    assert.equal(summary.totalExpenses, 20_000 + 15_000 + 4_000 + 4_000 + 350);
    assert.equal(summary.netProfit, 155_000 - 43_350);

    // Tabel cabang dan isi rinciannya harus berjumlah sama dengan ringkasan.
    const [row] = await getProfitLossByBranch(filters);
    assert.deepEqual(
      [row.branchId, row.omzet, row.expenses, row.losses, row.netProfit, row.transactionCount],
      [branch, 155_000, 20_350, 23_000, summary.netProfit, 3],
    );
    const all = { fromKey: day, toKey: day };
    const rows = await getProfitLossByBranch(all);
    assert.equal(
      rows.reduce((sum, item) => sum + item.netProfit, 0),
      (await getProfitLossSummary(all)).netProfit,
    );
    const notes = await getProfitLossNotes(filters);
    assert.deepEqual(notes.expenses.map((note) => note.amount), [20_000]);
    assert.deepEqual(notes.shortages.map((note) => note.amount), [15_000]);
    assert.deepEqual(
      notes.stock.map((item) => [item.name, item.qty, item.amount, item.wasteAmount]),
      [["Basreng", -1, -2_000, 0], ["Cimol", 3, 6_000, 4_000]],
    );

    const elsewhere = await getProfitLossSummary({ ...filters, branchId: other });
    assert.deepEqual([elsewhere.netProfit, elsewhere.cashShortage, elsewhere.unverifiedShiftCount], [0, 0, 0]);
    const nextDay = await getProfitLossSummary({ ...filters, fromKey: "2025-03-11", toKey: "2025-03-11" });
    assert.equal(nextDay.totalExpenses, 0);

    // Modal menu yang berubah juga dua baris, terbaru di atas.
    await shift(sold, "PENDING", null, other);
    const { rows: [stock] } = await pool.query(
      "INSERT INTO shift_stock (shift_id, product_name, opening_stock, sold_qty, unit_hpp, unit_price) VALUES ($1, 'Cimol', 10, 7, 2100, 6000) RETURNING id",
      [sold],
    );
    for (const [hour, qty, hpp] of [["10", 4, 2_000], ["11", 3, 2_100]] as const) {
      const { rows: [transaction] } = await pool.query(
        "INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received, created_at) VALUES ($1, $2, $3, $4, 'CASH', $5, $5, $6) RETURNING id",
        [sold, staff, other, randomUUID(), qty * 6_000, `${day}T${hour}:00:00+07:00`],
      );
      await pool.query(
        "INSERT INTO transaction_items (transaction_id, shift_stock_id, product_name, quantity, unit_price, unit_hpp, subtotal) VALUES ($1, $5, 'Cimol', $2, 6000, $3, $4)",
        [transaction.id, qty, hpp, qty * 6_000, stock.id],
      );
    }
    const modal = await getProfitLossSummary({ ...filters, branchId: other });
    assert.deepEqual(
      modal.hppItems.map((item) => [item.productName, item.qty, item.unitHpp, item.amount]),
      [["Cimol", 3, 2_100, 6_300], ["Cimol", 4, 2_000, 8_000]],
    );
    assert.equal(modal.totalHpp, 14_300);

    // Barang yang sama dengan harga berbeda tampil dua baris, terbaru di atas.
    await pool.query(
      "INSERT INTO raw_materials (id, name, category, purchase_unit, usage_unit, conversion_factor, business_unit_id) SELECT $1::uuid, $1::text, 'PACKAGING', 'pak', 'lembar', 100, business_unit_id FROM branches WHERE id = $2",
      [material, other],
    );
    for (const [hour, qty, cost] of [["10", 300, 5000], ["11", 200, 5500], ["12", 100, 5500]] as const) {
      const requestId = randomUUID();
      await pool.query(
        "INSERT INTO outlet_requests (id, branch_id, needed_date, status, requested_by_id, handled_by_id, handled_at) VALUES ($1, $2, $3, 'SENT', $4, $4, $5)",
        [requestId, other, day, staff, `${day}T${hour}:00:00+07:00`],
      );
      await pool.query(
        "INSERT INTO outlet_request_items (request_id, raw_material_id, requested_qty, sent_qty, unit_cost_cents) VALUES ($1, $2, $3, $3, $4)",
        [requestId, material, qty, cost],
      );
    }
    const supplied = await getProfitLossSummary({ ...filters, branchId: other });
    assert.deepEqual(
      supplied.outletSupplyItems.map((item) => [item.qtyLabel, item.unitPrice, item.unit, item.amount]),
      [["3 pak", 5_500, "pak", 16_500], ["3 pak", 5_000, "pak", 15_000]],
    );
    assert.equal(supplied.supplyExpenses, 31_500);
  } finally {
    await pool.query("DELETE FROM outlet_requests WHERE branch_id = $1", [other]);
    await pool.query("DELETE FROM raw_materials WHERE id = $1", [material]);
    await pool.query("DELETE FROM transactions WHERE shift_id = ANY($1)", [shiftIds]);
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = ANY($1)", [shiftIds]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1)", [shiftIds]);
    await pool.query("DELETE FROM branches WHERE id = ANY($1)", [[branch, other]]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [category]);
    await pool.query("DELETE FROM users WHERE id = $1", [staff]);
    await pool.end();
  }
});
