// Bayar campur (tunai + satu non-tunai): laci, setoran, QRIS, dan laporan harus
// cocok sampai rupiah terakhir. Butuh database lokal dan `pnpm dev`:
// node --env-file=.env --import tsx --test tests/split-payment.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import {
  cashPartOf,
  lastPaymentMethodChangeDirection,
  nonCashPartOf,
  paymentKind,
} from "../src/lib/payment-method";
import { getCashflowSummary } from "../src/queries/finance";
import { getLiveOpenShifts } from "../src/queries/live-shifts";
import { getPaymentMethodBreakdown } from "../src/queries/payment-methods";
import {
  getQrisReconciliationSummary,
  listReportCash,
  listReportTransactions,
} from "../src/queries/reports";
import { listQrisApprovals } from "../src/queries/sales";
import { getShiftTotals, listSettlementApprovals } from "../src/queries/shifts";
import { buildReportCsv, getDailyReport } from "../src/services/reports";

const BASE_URL = process.env.TEST_BASE_URL ?? "http://localhost:3000";
const PRICE = 7_350;
const OPENING_CASH = 100_000;

function proofKey() {
  return `qris/${new Date().toISOString().slice(0, 7)}/${randomUUID()}.jpg`;
}

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

async function createFixture() {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const feeMethodId = randomUUID();
  const feeMethodName = `ZZ Dompet ${feeMethodId.slice(0, 6)}`;

  for (const [id, role] of [
    [staffId, "STAFF_PENJUALAN"],
    [adminId, "OWNER"],
  ]) {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'ZZ Campur', $1::text, 'unused', $2)",
      [id, role],
    );
  }
  await pool.query(
    "INSERT INTO branches (id, name) VALUES ($1::uuid, 'ZZ Campur')",
    [branchId],
  );
  await pool.query(
    "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,$4)",
    [shiftId, staffId, branchId, OPENING_CASH],
  );
  await pool.query(
    `INSERT INTO shift_stock
      (id, shift_id, product_name, category, unit_price, opening_stock)
     VALUES ($1,$2,'ZZ Produk Campur','Snack',$3,100)`,
    [stockId, shiftId, PRICE],
  );
  // Metode non-tunai kedua: wajib referensi, biaya admin 0,7%.
  await pool.query(
    `INSERT INTO payment_methods
      (id, code, name, kind, require_proof_photo, require_reference, fee_percent_bps, sort_order)
     VALUES ($1,$2,$3,'NON_CASH',false,true,70,9000)`,
    [feeMethodId, `ZZ_${feeMethodId.slice(0, 8).toUpperCase()}`, feeMethodName],
  );

  const staff = await cookie(staffId);
  const admin = await cookie(adminId);
  const call = (method: string, path: string, body: unknown, auth: string) =>
    fetch(`${BASE_URL}${path}`, {
      method,
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify(body),
    });

  return {
    pool,
    staffId,
    adminId,
    branchId,
    shiftId,
    stockId,
    feeMethodId,
    feeMethodName,
    staff,
    admin,
    call,
    sell: (quantity: number, payment: Record<string, unknown>, key?: string) =>
      fetch(`${BASE_URL}/api/shifts/${shiftId}/transactions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: staff,
          ...(key ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify({
          items: [{ shiftStockId: stockId, quantity }],
          cashReceived: PRICE * quantity,
          ...payment,
        }),
      }),
    correct: (id: string, body: unknown) =>
      call(
        "PATCH",
        `/api/shifts/${shiftId}/transactions/${id}/payment-method`,
        body,
        staff,
      ),
    async destroy() {
      await pool.query(
        `DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])`,
        [[staffId, adminId]],
      );
      await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
      await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
      await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
      await pool.query("DELETE FROM payment_methods WHERE id = $1", [feeMethodId]);
      await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
      await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
        [staffId, adminId],
      ]);
      await pool.end();
    },
  };
}

async function created(response: Response) {
  const payload = await response.json();
  assert.equal(response.status, 201, JSON.stringify(payload));
  return payload.transaction;
}

test("helper bayar campur membagi total tanpa sisa", () => {
  const split = { paymentMethod: "QRIS" as const, total: 22_050, splitCashAmount: 10_001 };
  assert.equal(paymentKind(split), "SPLIT");
  assert.equal(cashPartOf(split), 10_001);
  assert.equal(nonCashPartOf(split), 12_049);
  const cash = { paymentMethod: "CASH" as const, total: 9_000, splitCashAmount: 0 };
  assert.equal(cashPartOf(cash), 9_000);
  assert.equal(nonCashPartOf(cash), 0);

  const direction = lastPaymentMethodChangeDirection;
  assert.equal(
    direction({ original: "CASH", current: "SPLIT", changedFrom: "QRIS", changeCount: 2 }),
    "QRIS → Campur",
  );
  // Data lama tanpa `changedFrom` tetap terbaca seperti sebelumnya.
  assert.equal(direction({ original: "CASH", current: "QRIS" }), "Tunai → QRIS");
  assert.equal(
    direction({ original: "CASH", current: "CASH", changeCount: 2 }),
    "QRIS → Tunai",
  );
});

test("laci, setoran, QRIS, dan laporan cocok sampai rupiah terakhir", async () => {
  const f = await createFixture();
  try {
    // Penolakan input yang bukan campur sungguhan.
    const photo = { qrisPhotoKey: proofKey() };
    for (const [payment, why] of [
      [{ paymentMethod: "QRIS", splitCashAmount: PRICE, ...photo }, "tunai = total"],
      [{ paymentMethod: "QRIS", splitCashAmount: PRICE + 1, ...photo }, "tunai > total"],
      [{ paymentMethod: "QRIS", splitCashAmount: -1, ...photo }, "negatif"],
      [{ paymentMethod: "CASH", splitCashAmount: 1_000 }, "tanpa non-tunai"],
      [{ paymentMethod: "QRIS", splitCashAmount: 1_000 }, "tanpa foto"],
      [
        { paymentMethod: "QRIS", paymentMethodId: f.feeMethodId, splitCashAmount: 1_000 },
        "tanpa referensi wajib",
      ],
    ] as const) {
      assert.equal((await f.sell(1, payment)).status, 400, why);
    }

    const cash = await created(
      await f.sell(1, { paymentMethod: "CASH", cashReceived: 10_000 }),
    );
    const qris = await created(
      await f.sell(2, { paymentMethod: "QRIS", qrisPhotoKey: proofKey() }),
    );
    const splitPayment = {
      paymentMethod: "QRIS",
      splitCashAmount: 10_001,
      qrisReference: "RRN-CAMPUR",
      qrisPhotoKey: proofKey(),
    };
    const key = randomUUID();
    const split = await created(await f.sell(3, splitPayment, key));
    assert.equal(split.splitCashAmount, 10_001);
    assert.equal(split.paymentFeeAmount, 0);

    const replay = await f.sell(3, splitPayment, key);
    const replayed = (await replay.json()).transaction;
    assert.equal(replayed.id, split.id, "kirim ulang tidak mencatat ganda");
    assert.equal(replayed.splitCashAmount, 10_001);

    const feeSplit = await created(
      await f.sell(4, {
        paymentMethod: "QRIS",
        paymentMethodId: f.feeMethodId,
        splitCashAmount: 333,
        qrisReference: "DOMPET-1",
      }),
    );
    // Biaya 0,7% hanya dari 29.067, bukan dari 29.400.
    assert.equal(feeSplit.paymentFeeAmount, 203);

    const voided = await created(
      await f.sell(5, {
        paymentMethod: "QRIS",
        splitCashAmount: 20_000,
        qrisPhotoKey: proofKey(),
      }),
    );
    const { rows: [soldBefore] } = await f.pool.query(
      "SELECT sold_qty FROM shift_stock WHERE id = $1",
      [f.stockId],
    );
    assert.equal(soldBefore.sold_qty, 15);
    assert.equal(
      (
        await f.call(
          "PATCH",
          `/api/admin/transactions/${voided.id}/void`,
          { reason: "Salah input bayar campur" },
          f.admin,
        )
      ).status,
      200,
    );

    const total = PRICE * 10;
    const cashTotal = PRICE + 10_001 + 333;
    const nonCashTotal = PRICE * 2 + 12_049 + 29_067;
    assert.equal(cashTotal + nonCashTotal, total);

    const today = jakartaDateKey();
    const filters = { fromKey: today, toKey: today, branchId: f.branchId };
    const table = { dir: "desc" as const, q: "", pageSize: 50, offset: 0 };

    // Shift.
    const totals = await getShiftTotals(f.shiftId);
    assert.equal(totals.totalSales, total);
    assert.equal(totals.totalCashSales, cashTotal);
    assert.equal(totals.totalQrisSales, nonCashTotal);
    assert.equal(totals.pendingQrisSales, nonCashTotal);
    assert.equal(totals.totalTransactions, 4, "campur dihitung satu transaksi");
    const live = (await getLiveOpenShifts()).find((row) => row.id === f.shiftId);
    assert.equal(live?.cashSales, cashTotal);
    assert.equal(live?.qrisSales, nonCashTotal);

    // Laporan.
    const days = await getDailyReport(filters);
    assert.equal(days.reduce((sum, day) => sum + day.cash, 0), cashTotal);
    assert.equal(days.reduce((sum, day) => sum + day.qris, 0), nonCashTotal);
    assert.equal(days.reduce((sum, day) => sum + day.total, 0), total);

    const breakdown = await getPaymentMethodBreakdown(filters);
    const row = (name: string) => breakdown.find((item) => item.name === name);
    assert.equal(breakdown.length, 3);
    assert.deepEqual(
      [row("Tunai")?.grossAmount, row("Tunai")?.transactionCount, row("Tunai")?.splitCount],
      [cashTotal, 1, 2],
    );
    assert.deepEqual(
      [row("QRIS")?.grossAmount, row("QRIS")?.transactionCount],
      [PRICE * 2 + 12_049, 2],
    );
    assert.deepEqual(
      [row(f.feeMethodName)?.grossAmount, row(f.feeMethodName)?.feeAmount],
      [29_067, 203],
    );
    assert.equal(breakdown.reduce((sum, item) => sum + item.grossAmount, 0), total);
    assert.equal(breakdown.reduce((sum, item) => sum + item.transactionCount, 0), 4);

    const byMethod = async (paymentMethod?: "CASH" | "QRIS" | "SPLIT") => {
      const list = await listReportTransactions(
        { ...filters, paymentMethod },
        { ...table, sort: "total" as const },
      );
      assert.equal(
        list.rows.reduce((sum, item) => sum + item.amount, 0),
        list.totalAmount,
      );
      return [list.total, list.totalAmount];
    };
    assert.deepEqual(await byMethod(), [4, total]);
    assert.deepEqual(await byMethod("CASH"), [3, cashTotal]);
    assert.deepEqual(await byMethod("QRIS"), [3, nonCashTotal]);
    assert.deepEqual(await byMethod("SPLIT"), [2, PRICE * 7]);

    const summary = await getQrisReconciliationSummary(filters);
    assert.equal(summary.totalAmount, nonCashTotal);
    assert.equal(summary.pendingAmount, nonCashTotal);
    assert.equal(summary.missingRefAmount, PRICE * 2);

    const queue = await listQrisApprovals(
      "PENDING",
      {},
      { ...table, sort: "total", q: "ZZ Campur" },
    );
    assert.equal(queue.total, 3);
    assert.equal(queue.totalAmount, nonCashTotal);
    assert.deepEqual(
      queue.rows.map((item) => item.nonCashAmount),
      [29_067, PRICE * 2, 12_049],
    );

    // Ekspor: kolom tunai + non-tunai menutup total.
    const csv = await buildReportCsv("transaksi", filters);
    assert.ok(csv.content.includes('"CAMPUR"'));
    assert.ok(csv.content.includes('"22050","10001","12049"'));
    const finance = await buildReportCsv("keuangan", filters);
    assert.ok(finance.content.includes(`"${cashTotal}","${nonCashTotal}"`));
    const qrisCsv = await buildReportCsv("qris", filters);
    assert.ok(qrisCsv.content.includes('"29400","333","29067"'));

    // Admin: campur pertama terverifikasi, campur berbiaya bermasalah.
    for (const [id, decision] of [
      [qris.id, "VERIFIED"],
      [split.id, "VERIFIED"],
      [feeSplit.id, "DISPUTED"],
    ]) {
      const response = await f.call(
        "PATCH",
        `/api/admin/transactions/${id}/qris`,
        { decision, reference: `REF-${decision}`, note: "Dicek saat uji campur" },
        f.admin,
      );
      assert.equal(response.status, 200, JSON.stringify(await response.json()));
    }
    const flowFilters = { ...filters };
    const flow = await getCashflowSummary(flowFilters);
    assert.equal(flow.verifiedQris, PRICE * 2 + 12_049);
    assert.equal(flow.pendingQrisAmount, 0);

    // Tutup shift: laci hanya bertambah bagian tunai.
    const drawer = OPENING_CASH + cashTotal;
    const close = await f.call(
      "POST",
      `/api/shifts/${f.shiftId}/close`,
      {
        closingCash: drawer,
        stockCounts: [{ shiftStockId: f.stockId, physicalStock: 90 }],
      },
      f.staff,
    );
    assert.equal(close.status, 200, JSON.stringify(await close.json()));
    const { rows: [shift] } = await f.pool.query(
      "SELECT expected_cash, cash_difference, total_sales, total_cash_sales, total_qris_sales FROM shifts WHERE id = $1",
      [f.shiftId],
    );
    assert.deepEqual(shift, {
      expected_cash: drawer,
      cash_difference: 0,
      total_sales: total,
      total_cash_sales: cashTotal,
      total_qris_sales: nonCashTotal,
    });

    // Setoran: QRIS bermasalah menambah kewajiban sebesar bagian non-tunainya.
    const settlements = await listSettlementApprovals("PENDING", {
      ...table,
      sort: "closedAt",
      q: "ZZ Campur",
    });
    const settlement = settlements.rows.find((item) => item.id === f.shiftId);
    assert.equal(settlement?.cashSales, cashTotal);
    assert.equal(settlement?.disputedQrisSales, 29_067);
    assert.equal(settlement?.finalObligation, drawer + 29_067);
    const cashReport = await listReportCash(filters, { ...table, sort: "cashSales" });
    assert.equal(cashReport.rows[0].cashSales, cashTotal);
    assert.equal(cashReport.rows[0].disputedQrisSales, 29_067);
    const settle = await f.call(
      "PATCH",
      `/api/admin/shifts/${f.shiftId}/settlement`,
      { actualSettlement: drawer + 29_067, returnToKitchen: false },
      f.admin,
    );
    assert.equal(
      settle.status,
      200,
      `setoran pas diterima tanpa catatan: ${JSON.stringify(await settle.json())}`,
    );

    // Semua halaman yang menampilkan transaksi campur bisa dibuka.
    for (const [path, text] of [
      [`/admin/laporan/transaksi/${split.id}`, "Dibayar tunai"],
      ["/admin/laporan/transaksi?method=SPLIT", "Campur"],
      ["/admin/laporan/pembayaran", "trx campur"],
      ["/admin/persetujuan/qris?status=bermasalah", "campur, total"],
      [`/shifts/${f.shiftId}`, "Campur"],
      ["/admin/audit", "ZZ Campur"],
    ]) {
      const page = await fetch(`${BASE_URL}${path}`, { headers: { Cookie: f.admin } });
      assert.equal(page.status, 200, path);
      assert.ok((await page.text()).includes(text), `${path} memuat "${text}"`);
    }
    assert.ok(cash.id);
  } finally {
    await f.destroy();
  }
});

test("koreksi 15 menit dari dan ke bayar campur", async () => {
  const f = await createFixture();
  try {
    const total = PRICE * 4;
    const reason = "Salah pilih cara bayar";
    const sale = await created(
      await f.sell(4, { paymentMethod: "CASH", cashReceived: 50_000 }),
    );
    const ok = async (body: Record<string, unknown>) => {
      const response = await f.correct(sale.id, { reason, ...body });
      const payload = await response.json();
      assert.equal(response.status, 200, JSON.stringify(payload));
      assert.equal(payload.totals.totalSales, total);
      assert.equal(
        payload.totals.totalCashSales + payload.totals.totalQrisSales,
        total,
      );
      assert.equal(payload.totals.totalTransactions, 1);
      return payload;
    };
    const proof = { qrisReference: "RRN-1", qrisPhotoKey: proofKey() };

    // Penolakan.
    for (const body of [
      { targetMethod: "SPLIT", splitCashAmount: 5_000 },
      { targetMethod: "SPLIT", ...proof },
      { targetMethod: "SPLIT", splitCashAmount: total, ...proof },
      { targetMethod: "CASH", cashReceived: total },
    ]) {
      assert.equal((await f.correct(sale.id, { reason, ...body })).status, 400);
    }

    // Tunai → campur.
    let result = await ok({ targetMethod: "SPLIT", splitCashAmount: 9_400, ...proof });
    assert.equal(result.totals.totalCashSales, 9_400);
    assert.equal(result.transaction.paymentMethodName, "QRIS");
    assert.equal(result.transaction.paymentMethodChangedFrom, "CASH");
    assert.equal(result.transaction.changeAmount, 0);

    // Campur → campur: nominal sama ditolak, nominal/metode baru diterima.
    assert.equal(
      (await f.correct(sale.id, { reason, targetMethod: "SPLIT", splitCashAmount: 9_400 }))
        .status,
      400,
    );
    result = await ok({
      targetMethod: "SPLIT",
      splitCashAmount: 400,
      paymentMethodId: f.feeMethodId,
    });
    assert.equal(result.totals.totalCashSales, 400);
    assert.equal(result.transaction.qrisReference, "RRN-1", "bukti lama dipakai");
    assert.equal(result.transaction.paymentMethodName, f.feeMethodName);

    const row = async () =>
      (
        await f.pool.query(
          `SELECT payment_method, split_cash_amount, payment_method_id, payment_fee_amount,
                  original_payment_method, original_split_cash_amount,
                  payment_method_change_count, qris_status
           FROM transactions WHERE id = $1`,
          [sale.id],
        )
      ).rows[0];
    assert.equal((await row()).payment_fee_amount, 203);

    // Campur → QRIS penuh, lalu → tunai: biaya dan id metode ikut benar.
    result = await ok({ targetMethod: "QRIS" });
    assert.equal(result.totals.totalCashSales, 0);
    assert.equal((await row()).payment_fee_amount, Math.round(total * 0.007));
    const live = (await getLiveOpenShifts()).find((item) => item.id === f.shiftId);
    assert.ok(live);
    result = await ok({ targetMethod: "CASH", cashReceived: 30_000 });
    assert.equal(result.totals.totalCashSales, total);
    assert.equal(result.transaction.changeAmount, 600);
    const afterCash = await row();
    assert.equal(afterCash.payment_fee_amount, 0);
    assert.equal(afterCash.split_cash_amount, 0);
    assert.notEqual(afterCash.payment_method_id, f.feeMethodId);
    assert.equal(afterCash.original_payment_method, "CASH");
    assert.equal(afterCash.payment_method_change_count, 4);

    const today = jakartaDateKey();
    const filters = { fromKey: today, toKey: today, branchId: f.branchId };
    const breakdown = await getPaymentMethodBreakdown(filters);
    assert.deepEqual(
      breakdown.map((item) => [item.name, item.kind, item.grossAmount]),
      [["Tunai", "CASH", total]],
    );

    // Transaksi yang awalnya campur menyimpan bagian tunai asal, dan setelah
    // diverifikasi admin tidak bisa diubah staff.
    const split = await created(
      await f.sell(1, {
        paymentMethod: "QRIS",
        splitCashAmount: 350,
        qrisPhotoKey: proofKey(),
      }),
    );
    const changed = await f.correct(split.id, {
      reason,
      targetMethod: "SPLIT",
      splitCashAmount: 5_350,
    });
    assert.equal(changed.status, 200);
    const { rows: [origin] } = await f.pool.query(
      "SELECT original_payment_method, original_split_cash_amount, split_cash_amount FROM transactions WHERE id = $1",
      [split.id],
    );
    assert.deepEqual(origin, {
      original_payment_method: "QRIS",
      original_split_cash_amount: 350,
      split_cash_amount: 5_350,
    });
    const verify = await f.call(
      "PATCH",
      `/api/admin/transactions/${split.id}/qris`,
      { decision: "VERIFIED", reference: "RRN-2" },
      f.admin,
    );
    assert.equal(verify.status, 200);
    for (const body of [
      { targetMethod: "CASH", cashReceived: PRICE },
      { targetMethod: "SPLIT", splitCashAmount: 1_000 },
      { targetMethod: "QRIS" },
    ]) {
      const blocked = await f.correct(split.id, { reason, ...body });
      assert.equal(blocked.status, 409);
      assert.match((await blocked.json()).error, /diverifikasi admin/i);
    }
  } finally {
    await f.destroy();
  }
});
