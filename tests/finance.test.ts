// Unit tests run without a database:
// node --import tsx --test --test-name-pattern "schema|validation|sync|metrics" tests/finance.test.ts
// Integration test requires local PostgreSQL and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/finance.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { SignJWT } from "jose";
import { recordedElsewhere } from "../src/lib/finance-categories";
import { jakartaDateKey } from "../src/lib/format";
import {
  financeEntrySchema,
  voidFinanceEntrySchema,
} from "../src/lib/validation";
import { computeProfitLossMetrics } from "../src/queries/finance";
import {
  getCashflowSummary,
  getProfitLossSummary,
  KITCHEN_SUPPLY_LABEL,
} from "../src/queries/finance";
import {
  createRawMaterialPurchase,
  voidRawMaterialPurchase,
} from "../src/services/raw-material-purchases";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

test("financeEntrySchema validation accepts valid entries and rejects bad input", () => {
  const valid = {
    type: "EXPENSE",
    category: "Sewa",
    paymentMethod: "CASH",
    amount: 25_000,
    description: "Beli minyak goreng",
  };

  const parsed = financeEntrySchema.safeParse(valid);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.entryDate, undefined, "entryDate defaults on the server");
    assert.equal(parsed.data.branchId, undefined);
    assert.equal(parsed.data.paymentMethod, "CASH");
  }

  const branchNulled = financeEntrySchema.safeParse({
    ...valid,
    branchId: "",
    entryDate: "2026-12-03",
  });
  assert.equal(branchNulled.success, true);
  if (branchNulled.success) {
    assert.equal(branchNulled.data.branchId, null);
    assert.equal(branchNulled.data.entryDate, "2026-12-03");
  }

  assert.equal(
    financeEntrySchema.safeParse({ ...valid, entryDate: "2026-02-31" }).success,
    false,
    "calendar-invalid date must be rejected",
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, entryDate: "03-12-2026" }).success,
    false,
    "date must use YYYY-MM-DD",
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, category: "a" }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, description: " " }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, note: "x".repeat(501) }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, amount: 0 }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, amount: -1 }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, amount: 1.5 }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, paymentMethod: "DEBIT" }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({ ...valid, type: "OTHER" }).success,
    false,
  );
  assert.equal(
    financeEntrySchema.safeParse({
      ...valid,
      note: "",
      branchId: null,
      type: "INCOME",
      category: "Pemasukan lain",
      paymentMethod: "TRANSFER",
    }).success,
    true,
    "empty note and null branch are allowed",
  );
});

test("voidFinanceEntrySchema validation requires a reversal reason", () => {
  assert.equal(voidFinanceEntrySchema.safeParse({ reason: "pendek" }).success, false);
  assert.equal(
    voidFinanceEntrySchema.safeParse({ reason: "Salah input nominal" }).success,
    true,
  );
  assert.equal(voidFinanceEntrySchema.safeParse({}).success, false);
});

test("profit loss metrics handle profit, zero revenue and margin math", () => {
  const profit = computeProfitLossMetrics({
    omzet: 100_000,
    totalHpp: 60_000,
    shiftExpenses: 5_000,
    generalExpenses: 7_000,
    otherIncome: 2_000,
  });
  assert.equal(profit.grossProfit, 40_000);
  assert.equal(profit.grossMarginPct, 40);
  assert.equal(profit.totalExpenses, 12_000);
  assert.equal(profit.netProfit, 30_000);
  assert.equal(profit.netMarginPct, 30);

  const zeroRevenue = computeProfitLossMetrics({
    omzet: 0,
    totalHpp: 0,
    shiftExpenses: 0,
    generalExpenses: 0,
    otherIncome: 0,
  });
  assert.deepEqual(zeroRevenue, {
    grossProfit: 0,
    grossMarginPct: 0,
    totalExpenses: 0,
    netProfit: 0,
    netMarginPct: 0,
  });

  const zeroHpp = computeProfitLossMetrics({
    omzet: 25_000,
    totalHpp: 0,
    shiftExpenses: 0,
    generalExpenses: 0,
    otherIncome: 0,
  });
  assert.equal(zeroHpp.grossProfit, 25_000);
  assert.equal(zeroHpp.grossMarginPct, 100);
  assert.equal(zeroHpp.netMarginPct, 100);

  const loss = computeProfitLossMetrics({
    omzet: 10_000,
    totalHpp: 6_000,
    shiftExpenses: 5_000,
    generalExpenses: 7_000,
    otherIncome: 0,
  });
  assert.equal(loss.grossProfit, 4_000);
  assert.equal(loss.totalExpenses, 12_000);
  assert.equal(loss.netProfit, -8_000);
  assert.equal(loss.netMarginPct, -80);
  assert.ok(Number.isFinite(loss.grossMarginPct));
});

test("profit-loss integration: sale, approved expense, finance entry then void", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }
  if (new URL(databaseUrl).hostname !== "localhost") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }
  if (!process.env.SESSION_SECRET) {
    t.skip("SESSION_SECRET tidak diset");
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("select 1");
  } catch {
    await pool.end();
    t.skip("PostgreSQL lokal tidak aktif");
    return;
  }

  try {
    const ping = await fetch(`${base}/api/products`);
    if (ping.status >= 500) {
      await pool.end();
      t.skip("Server lokal tidak aktif");
      return;
    }
  } catch {
    await pool.end();
    t.skip("Server lokal tidak aktif");
    return;
  }

  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }

  const suffix = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const staffId = randomUUID();
  const branchId = randomUUID();
  const productId = randomUUID();
  const categoryId = randomUUID();
  const today = jakartaDateKey();
  const financeEntryIds: string[] = [];
  let shiftId: string | null = null;

  try {
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'Finance Admin', $2, 'unused', 'ADMIN')`,
      [adminId, `finance_admin_${suffix}`],
    );
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'Finance Staff', $2, 'unused', 'STAFF_PENJUALAN')`,
      [staffId, `finance_staff_${suffix}`],
    );
    await pool.query(
      "INSERT INTO branches (id, name) VALUES ($1::uuid, $2)",
      [branchId, `Cabang Finance ${suffix}`],
    );
    await pool.query(
      `INSERT INTO products (id, name, category, sell_price, hpp)
       VALUES ($1::uuid, $2, 'Gorengan', 5000, 3000)`,
      [productId, `Produk Finance ${suffix}`],
    );
    await pool.query(
      `INSERT INTO expense_categories (id, name, max_amount, sort_order)
       VALUES ($1::uuid, $2, 50000, 1)`,
      [categoryId, `Kategori Finance ${suffix}`],
    );

    const admin = await cookie(adminId);
    const staff = await cookie(staffId);

    // 1. Staff membuka shift dengan produk ber-HPP lalu menjual 2 item.
    const openResponse = await fetch(`${base}/api/shifts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        handoverId: await seedHandover(pool, {
          staffId,
          branchId,
          items: [{ productId, qty: 10 }],
        }),
      }),
    });
    assert.equal(openResponse.status, 201);
    shiftId = (await openResponse.json()).shiftId as string;
    assert.ok(shiftId);

    const { rows: [stock] } = await pool.query(
      "SELECT id FROM shift_stock WHERE shift_id = $1",
      [shiftId],
    );
    const saleResponse = await fetch(
      `${base}/api/shifts/${shiftId}/transactions`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: staff },
        body: JSON.stringify({
          items: [{ shiftStockId: stock.id, quantity: 2 }],
          paymentMethod: "CASH",
          cashReceived: 10_000,
        }),
      },
    );
    assert.equal(saleResponse.status, 201);

    // 2. Pengeluaran shift dibuat staff lalu disetujui admin.
    const expenseResponse = await fetch(
      `${base}/api/shifts/${shiftId}/expenses`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: staff },
        body: JSON.stringify({
          categoryId,
          description: "Beli es batu",
          amount: 5_000,
        }),
      },
    );
    assert.equal(expenseResponse.status, 201);
    const expenseId = (await expenseResponse.json()).expense.id as string;

    const approveResponse = await fetch(
      `${base}/api/admin/expenses/${expenseId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ decision: "APPROVED" }),
      },
    );
    assert.equal(approveResponse.status, 200);

    // 3. Biaya umum + pemasukan lain dicatat lewat API buku kas.
    async function createEntry(body: Record<string, unknown>) {
      const response = await fetch(`${base}/api/admin/finance/entries`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 201);
      const entry = (await response.json()).entry as { id: string };
      financeEntryIds.push(entry.id);
      return entry;
    }

    const generalExpense = await createEntry({
      entryDate: today,
      type: "EXPENSE",
      category: "Peralatan",
      branchId,
      paymentMethod: "TRANSFER",
      amount: 7_000,
      description: "Beli kompor",
    });
    await createEntry({
      entryDate: today,
      type: "INCOME",
      category: "Pemasukan lain",
      branchId,
      paymentMethod: "CASH",
      amount: 2_000,
      description: "Jual kardus bekas",
    });

    // 4. Ringkasan laba rugi sesuai angka yang diharapkan.
    const filters = { fromKey: today, toKey: today, branchId };
    const summary = await getProfitLossSummary(filters);
    assert.equal(summary.omzet, 10_000);
    assert.equal(summary.totalHpp, 6_000);
    assert.equal(summary.grossProfit, 4_000);
    assert.equal(summary.grossMarginPct, 40);
    assert.equal(summary.shiftExpenses, 5_000);
    assert.equal(summary.generalExpenses, 7_000);
    assert.equal(summary.otherIncome, 2_000);
    assert.equal(summary.totalExpenses, 12_000);
    assert.equal(summary.netProfit, -6_000);
    assert.equal(summary.zeroHppQty, 0);
    assert.equal(summary.products.length, 1);
    assert.equal(summary.products[0].qtySold, 2);
    assert.equal(summary.products[0].totalHpp, 6_000);

    const operational = summary.expenseCategories.find(
      (row) => row.categoryName === "Peralatan",
    );
    assert.equal(operational?.source, "GENERAL");
    assert.equal(operational?.amount, 7_000);

    // 5. Void biaya umum → angka terkoreksi + audit log tercatat.
    const voidResponse = await fetch(
      `${base}/api/admin/finance/entries/${generalExpense.id}/void`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ reason: "Salah input nominal pengeluaran" }),
      },
    );
    assert.equal(voidResponse.status, 200);

    const corrected = await getProfitLossSummary(filters);
    assert.equal(corrected.generalExpenses, 0);
    assert.equal(corrected.totalExpenses, 5_000);
    assert.equal(corrected.netProfit, 1_000);

    const { rows: createAudits } = await pool.query(
      `SELECT action, entity_type, before, after
         FROM audit_logs
        WHERE entity_id = $1
        ORDER BY created_at`,
      [generalExpense.id],
    );
    assert.equal(createAudits.length, 2);
    assert.equal(createAudits[0].action, "FINANCE_ENTRY_CREATE");
    assert.equal(createAudits[0].entity_type, "FINANCE_ENTRY");
    assert.equal(createAudits[0].after.amount, 7_000);
    assert.equal(createAudits[1].action, "FINANCE_ENTRY_VOID");
    assert.equal(createAudits[1].before.status, "ACTIVE");
    assert.equal(createAudits[1].after.status, "VOID");
    assert.equal(
      createAudits[1].after.voidReason,
      "Salah input nominal pengeluaran",
    );

    // 6. Buku kas & arus kas ikut terkoreksi.
    const cashflow = await getCashflowSummary(filters);
    assert.equal(cashflow.otherIncome, 2_000);
    assert.equal(cashflow.approvedShiftExpenses, 5_000);
    assert.equal(cashflow.generalExpenses, 0);
    // Pengeluaran shift sudah dipotong dari setoran, jadi tidak keluar lagi.
    assert.equal(cashflow.totalOutflow, 0);
    assert.equal(cashflow.netCashflow, cashflow.totalInflow);
  } finally {
    const entityIds = [...financeEntryIds];
    if (entityIds.length > 0) {
      await pool.query(
        "DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])",
        [entityIds],
      );
      await pool.query(
        "DELETE FROM finance_entries WHERE id = ANY($1::uuid[])",
        [entityIds],
      );
    }
    if (shiftId) {
      await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [shiftId]);
      await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
      await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
      await clearHandovers(pool, [branchId]);
      await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    }
    await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [categoryId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [adminId, staffId],
    ]);
    await pool.end();
  }
});

test("belanja bahan produksi tidak mengurangi laba dua kali", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl || new URL(databaseUrl).hostname !== "localhost") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }
  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await pool.query("select 1");
  } catch {
    await pool.end();
    t.skip("PostgreSQL lokal tidak aktif");
    return;
  }

  const suffix = randomUUID().slice(0, 8);
  const unitId = randomUUID();
  const actorId = randomUUID();
  const productId = randomUUID();
  const recipeId = randomUUID();
  const ids = { main: randomUUID(), pack: randomUUID(), oil: randomUUID() };
  const today = jakartaDateKey();
  const filters = { fromKey: today, toKey: today, businessUnitId: unitId };
  let purchaseId: string | null = null;

  try {
    await pool.query(
      "INSERT INTO business_units (id, code, name) VALUES ($1, $2, $3)",
      [unitId, `T${suffix}`, `Unit Laba ${suffix}`],
    );
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1, 'Laba Admin', $2, 'unused', 'ADMIN')`,
      [actorId, `laba_admin_${suffix}`],
    );
    for (const [id, name, category] of [
      [ids.main, "Aci", "MAIN"],
      [ids.pack, "Plastik", "PACKAGING"],
      [ids.oil, "Minyak", "OIL"],
    ]) {
      await pool.query(
        `INSERT INTO raw_materials (id, name, category, purchase_unit, usage_unit, conversion_factor)
         VALUES ($1, $2, $3::raw_material_category, 'kg', 'gram', 1000)`,
        [id, `${name} ${suffix}`, category],
      );
    }

    const purchase = await createRawMaterialPurchase(
      {
        purchaseDate: today,
        businessUnitId: unitId,
        paymentMethod: "CASH",
        recordToFinance: true,
        items: [
          { rawMaterialId: ids.main, purchaseQty: 1, totalCost: 100_000 },
          { rawMaterialId: ids.pack, purchaseQty: 1, totalCost: 20_000 },
          { rawMaterialId: ids.oil, purchaseQty: 1, totalCost: 30_000 },
        ],
      },
      actorId,
    );
    purchaseId = purchase.id;

    // Semua belanja masih menjadi stok, belum mengurangi laba.
    const summary = await getProfitLossSummary(filters);
    assert.equal(summary.stockPurchases, 150_000);
    assert.equal(summary.generalExpenses, 0);
    assert.equal(summary.netProfit, 0);
    assert.deepEqual(summary.expenseCategories, []);

    // Kiriman ke dapur: kemasan & minyak jadi biaya, bahan produksi lewat HPP.
    await pool.query(
      "UPDATE raw_materials SET business_unit_id = $1 WHERE id = ANY($2::uuid[])",
      [unitId, Object.values(ids)],
    );
    for (const id of Object.values(ids)) {
      await pool.query(
        `INSERT INTO raw_material_movements
           (raw_material_id, type, location, qty_delta, balance_after, unit_cost_cents)
         SELECT id, 'TRANSFER', 'KITCHEN', 500, 500, avg_unit_cost_cents
         FROM raw_materials WHERE id = $1`,
        [id],
      );
    }
    const delivered = await getProfitLossSummary(filters);
    assert.equal(delivered.supplyExpenses, 25_000);
    assert.equal(delivered.netProfit, -25_000);
    assert.deepEqual(delivered.expenseCategories, [
      { categoryName: KITCHEN_SUPPLY_LABEL, amount: 25_000, source: "GENERAL" },
    ]);

    // Uang keluar tetap utuh di arus kas.
    assert.equal((await getCashflowSummary(filters)).generalExpenses, 150_000);

    // Minyak yang dipakai resep ikut HPP, jadi bukan biaya lagi.
    await pool.query(
      `INSERT INTO products (id, name, category, sell_price, hpp)
       VALUES ($1, $2, 'Gorengan', 5000, 3000)`,
      [productId, `Produk Laba ${suffix}`],
    );
    await pool.query(
      "INSERT INTO product_recipes (id, product_id, batch_yield) VALUES ($1, $2, 10)",
      [recipeId, productId],
    );
    await pool.query(
      `INSERT INTO product_recipe_items (recipe_id, raw_material_id, qty_required)
       VALUES ($1, $2, 5)`,
      [recipeId, ids.oil],
    );
    const withRecipe = await getProfitLossSummary(filters);
    assert.equal(withRecipe.supplyExpenses, 10_000);

    // Sama halnya bila minyak masuk adonan, tanpa resep lama.
    await pool.query("DELETE FROM product_recipe_items WHERE recipe_id = $1", [
      recipeId,
    ]);
    assert.equal((await getProfitLossSummary(filters)).supplyExpenses, 25_000);
    const dough = await pool.query(
      "INSERT INTO doughs (name) VALUES ($1) RETURNING id",
      [`Adonan Laba ${suffix}`],
    );
    await pool.query(
      "INSERT INTO dough_materials (dough_id, raw_material_id) VALUES ($1, $2)",
      [dough.rows[0].id, ids.oil],
    );
    assert.equal((await getProfitLossSummary(filters)).supplyExpenses, 10_000);
    await pool.query("DELETE FROM doughs WHERE id = $1", [dough.rows[0].id]);

    // Nota dibatalkan: tidak tersisa di laba maupun arus kas.
    await voidRawMaterialPurchase(
      purchase.id,
      { reason: "Salah input nota belanja" },
      actorId,
    );
    const voided = await getProfitLossSummary(filters);
    assert.equal(voided.stockPurchases, 0);
    assert.equal(voided.generalExpenses, 0);
    assert.equal((await getCashflowSummary(filters)).generalExpenses, 0);
  } finally {
    const materialIds = Object.values(ids);
    await pool.query("DELETE FROM audit_logs WHERE actor_id = $1", [actorId]);
    await pool.query(
      "DELETE FROM raw_material_movements WHERE raw_material_id = ANY($1::uuid[])",
      [materialIds],
    );
    if (purchaseId) {
      await pool.query("DELETE FROM raw_material_purchases WHERE id = $1", [
        purchaseId,
      ]);
    }
    await pool.query("DELETE FROM finance_entries WHERE business_unit_id = $1", [
      unitId,
    ]);
    await pool.query("DELETE FROM product_recipes WHERE id = $1", [recipeId]);
    await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    await pool.query("DELETE FROM raw_materials WHERE id = ANY($1::uuid[])", [
      materialIds,
    ]);
    await pool.query("DELETE FROM users WHERE id = $1", [actorId]);
    await pool.query("DELETE FROM business_units WHERE id = $1", [unitId]);
    await pool.end();
  }
});

test("financeEntrySchema validation keeps daily pay and materials out of the cash book", () => {
  const entry = {
    entryDate: "2026-12-30",
    type: "EXPENSE",
    paymentMethod: "CASH",
    amount: 50_000,
    description: "Catatan uji",
  };
  for (const category of ["Uang harian", "Bahan Baku", "Pemasukan lain"]) {
    assert.equal(financeEntrySchema.safeParse({ ...entry, category }).success, false);
  }
  assert.equal(
    financeEntrySchema.safeParse({ ...entry, category: "Gaji bulanan" }).success,
    true,
  );
  assert.ok(recordedElsewhere("Uang harian Budi"));
  assert.ok(recordedElsewhere("Beli gas 3 kg"));
  assert.equal(recordedElsewhere("Gaji Desember"), null);
});
