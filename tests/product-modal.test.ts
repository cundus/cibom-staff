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

test("modal menu memakai produksi terakhir ditambah biaya dapur; tanpa produksi ditandai", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const [staff, branch, shift, cimol, basreng, cost] = Array.from({ length: 6 }, () => randomUUID());
  try {
    await pool.query("INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'ZZ', $1::text, 'unused', 'STAFF_PENJUALAN')", [staff]);
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $1::text)", [branch]);
    await pool.query("INSERT INTO products (id, name, category, sell_price, hpp) VALUES ($1::uuid, $1::text, 'Uji', 6000, 9999), ($2::uuid, $2::text, 'Uji', 6000, 2100)", [cimol, basreng]);
    const batch = (day: string, qty: number, total: number, status = "ACTIVE", retur: string | null = null) =>
      pool.query(
        "INSERT INTO production_batches (batch_code, product_id, production_date, qty_produced, qty_remaining, total_material_cost, unit_hpp, status, voided_at, voided_by_id, void_reason, source_shift_id) VALUES ($1, $2, $3, $4::int, 0, $5::int, $5::int / $4::int, $6::production_batch_status, case when $6::text = 'VOID' then now() end, case when $6::text = 'VOID' then $8::uuid end, case when $6::text = 'VOID' then 'uji batal' end, $7)",
        [randomUUID(), cimol, `${day}T12:00:00+07:00`, qty, total, status, retur, staff],
      );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, status, opening_cash, opened_at, closed_at, closing_cash, expected_cash, cash_difference, settlement_status) VALUES ($1, $2, $3, 'CLOSED', 0, '2024-02-20T08:00:00+07:00', '2024-02-20T20:00:00+07:00', 0, 0, 0, 'PENDING')",
      [shift, staff, branch],
    );
    await batch("2024-02-20", 100, 40_000);
    await batch("2024-02-20", 100, 60_000);
    await batch("2024-02-25", 100, 60_000);
    // Yang dibatalkan dan retur gerobak bukan modal produksi.
    await batch("2024-02-22", 100, 900_000, "VOID");
    await batch("2024-02-22", 100, 900_000, "ACTIVE", shift);

    // Biaya dapur hanya berlaku pada bulan uji.
    await pool.query("INSERT INTO kitchen_costs (id, category, name) VALUES ($1::uuid, 'GAJI', $1::text)", [cost]);
    await pool.query("INSERT INTO kitchen_cost_rates (cost_id, monthly_amount, start_month) VALUES ($1, 300000, '2024-02'), ($1, 0, '2024-03')", [cost]);

    const stockIds = new Map<string, string>();
    // Cimol kurang 1 dan rusak 1.
    for (const [product, sold, physical, waste] of [[cimol, 15, 3, 1], [basreng, 5, 15, 0]] as const) {
      const { rows: [stock] } = await pool.query(
        "INSERT INTO shift_stock (shift_id, product_id, product_name, opening_stock, sold_qty, physical_stock, waste_qty, unit_hpp, unit_price) VALUES ($1, $2::uuid, $2::text, 20, $3, $4, $5, 2100, 6000) RETURNING id",
        [shift, product, sold, physical, waste],
      );
      stockIds.set(product, stock.id);
    }
    // Sebelum produksi pertama, di antara dua produksi, dan sesudahnya.
    for (const [day, product, qty] of [["2024-02-18", cimol, 5], ["2024-02-24", cimol, 5], ["2024-02-24", basreng, 5], ["2024-02-26", cimol, 5]] as const) {
      const { rows: [sale] } = await pool.query(
        "INSERT INTO transactions (shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received, created_at) VALUES ($1, $2, $3, $4, 'CASH', $5, $5, $6) RETURNING id",
        [shift, staff, branch, randomUUID(), qty * 6_000, `${day}T10:00:00+07:00`],
      );
      await pool.query(
        "INSERT INTO transaction_items (transaction_id, shift_stock_id, product_id, product_name, quantity, unit_price, unit_hpp, subtotal) VALUES ($1, $2, $3::uuid, $3::text, $4, 6000, 2100, $5)",
        [sale.id, stockIds.get(product), product, qty, qty * 6_000],
      );
    }

    const filters = { fromKey: "2024-02-01", toKey: "2024-02-29", branchId: branch };
    const [summary, [row], notes] = await Promise.all([
      getProfitLossSummary(filters),
      getProfitLossByBranch(filters),
      getProfitLossNotes(filters),
    ]);
    // Sebelum produksi: 20 porsi dalam 3 hari jualan = 7 sehari. Sesudahnya
    // dibagi porsi yang diproduksi: 200 pada tanggal 20, 100 pada tanggal 25.
    const [before, day20, day25] = [Math.round(10_000 / 7), 50, 100];
    assert.deepEqual(
      summary.hppItems.map((item) => [item.productName, item.qty, item.unitHpp, item.confirmed]).sort(),
      [
        [basreng, 5, 2_100 + day20, false],
        [cimol, 5, 500 + before, true],
        [cimol, 5, 500 + day20, true],
        [cimol, 5, 600 + day25, true],
      ].sort(),
    );
    const modal = 5 * (2_100 + day20 + 500 + before + 500 + day20 + 600 + day25);
    assert.equal(summary.totalHpp, modal);
    assert.equal(summary.products.reduce((sum, item) => sum + item.totalHpp, 0), modal);
    // Rusak dan hilang hanya modal bahan.
    assert.deepEqual([summary.wasteCost, summary.missingStockCost], [500, 500]);
    assert.deepEqual(
      notes.stock.filter((item) => item.qty !== 0).map((item) => [item.name, item.qty, item.amount, item.wasteAmount]),
      [[cimol, 1, 500, 500]],
    );
    assert.deepEqual([row.totalHpp, row.losses, row.netProfit], [modal, 1_000, summary.netProfit]);
  } finally {
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shift]);
    await pool.query("DELETE FROM production_batches WHERE product_id = $1", [cimol]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shift]);
    await pool.query("DELETE FROM kitchen_costs WHERE id = $1", [cost]);
    await pool.query("DELETE FROM products WHERE id = ANY($1)", [[cimol, basreng]]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branch]);
    await pool.query("DELETE FROM users WHERE id = $1", [staff]);
    await pool.end();
  }
});
