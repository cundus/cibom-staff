// Integration tests for guarded payment-method correction (H06):
// node --env-file=.env --import tsx --test tests/payment-method-correction.test.ts
// Needs a local database and a running dev server (TEST_BASE_URL, default :3000).
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

const BASE_URL = process.env.TEST_BASE_URL ?? "http://localhost:3000";

type Fixture = {
  pool: Pool;
  staffId: string;
  otherStaffId: string;
  branchId: string;
  shiftId: string;
  stockId: string;
  staffCookie: string;
  otherCookie: string;
};

function proofKey() {
  const month = new Date().toISOString().slice(0, 7);
  return `qris/${month}/${randomUUID()}.jpg`;
}

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

async function createFixture(): Promise<Fixture> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const otherStaffId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();

  await pool.query(
    "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'H06 QA', $1::text, 'unused', 'STAFF_PENJUALAN')",
    [staffId],
  );
  await pool.query(
    "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'H06 Other', $1::text, 'unused', 'STAFF_PENJUALAN')",
    [otherStaffId],
  );
  await pool.query(
    "INSERT INTO branches (id, name) VALUES ($1::uuid, 'H06 QA Branch')",
    [branchId],
  );
  await pool.query(
    "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1::uuid,$2::uuid,$3::uuid,100000)",
    [shiftId, staffId, branchId],
  );
  await pool.query(
    `INSERT INTO shift_stock
      (id, shift_id, product_name, category, unit_price, opening_stock)
     VALUES ($1::uuid,$2::uuid,'Produk H06','Snack',5000,100)`,
    [stockId, shiftId],
  );

  return {
    pool,
    staffId,
    otherStaffId,
    branchId,
    shiftId,
    stockId,
    staffCookie: await cookie(staffId),
    otherCookie: await cookie(otherStaffId),
  };
}

async function destroyFixture(fixture: Fixture) {
  const { pool, shiftId, branchId, staffId, otherStaffId } = fixture;
  await pool.query(
    `DELETE FROM audit_logs
     WHERE entity_type = 'TRANSACTION'
       AND entity_id IN (SELECT id::text FROM transactions WHERE shift_id = $1::uuid)`,
    [shiftId],
  );
  await pool.query("DELETE FROM transactions WHERE shift_id = $1::uuid", [
    shiftId,
  ]);
  await pool.query("DELETE FROM shift_stock WHERE shift_id = $1::uuid", [
    shiftId,
  ]);
  await pool.query("DELETE FROM shifts WHERE id = $1::uuid", [shiftId]);
  await pool.query("DELETE FROM branches WHERE id = $1::uuid", [branchId]);
  await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
    [staffId, otherStaffId],
  ]);
  await pool.end();
}

type SaleOptions = {
  paymentMethod: "CASH" | "QRIS";
  total?: number;
  cashReceived?: number;
  createdAt?: Date;
  qrisStatus?: "PENDING" | "VERIFIED" | "DISPUTED";
};

async function insertSale(fixture: Fixture, options: SaleOptions) {
  const id = randomUUID();
  const total = options.total ?? 10_000;
  const isQris = options.paymentMethod === "QRIS";
  const cashReceived = isQris
    ? total
    : (options.cashReceived ?? total);
  const qrisStatus = isQris ? (options.qrisStatus ?? "PENDING") : null;
  const qrisReviewed =
    isQris && (options.qrisStatus ?? "PENDING") !== "PENDING";

  await fixture.pool.query(
    `INSERT INTO transactions
      (id, shift_id, staff_id, branch_id, invoice_number, payment_method,
       total, cash_received, change_amount, qris_reference, qris_photo_key,
       qris_status, qris_reviewed_by_id, qris_reviewed_at, status, created_at)
     VALUES
      ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,$6::payment_method,
       $7,$8,$9,$10,$11,$12::qris_status,$13::uuid,$14,'COMPLETED'::transaction_status,$15)`,
    [
      id,
      fixture.shiftId,
      fixture.staffId,
      fixture.branchId,
      `H06-${id.slice(0, 8).toUpperCase()}`,
      options.paymentMethod,
      total,
      cashReceived,
      cashReceived - total,
      isQris ? "RRN-H06-TEST" : null,
      isQris ? proofKey() : null,
      qrisStatus,
      qrisReviewed ? fixture.staffId : null,
      qrisReviewed ? new Date() : null,
      options.createdAt ?? new Date(),
    ],
  );

  return { id, total };
}

async function patchPaymentMethod(
  fixture: Fixture,
  transactionId: string,
  body: unknown,
  auth = fixture.staffCookie,
) {
  return fetch(
    `${BASE_URL}/api/shifts/${fixture.shiftId}/transactions/${transactionId}/payment-method`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: auth },
      body: JSON.stringify(body),
    },
  );
}

test("CASH → QRIS requires reason/reference/photo, queues PENDING and writes audit", async () => {
  assert.equal(
    new URL(process.env.DATABASE_URL!).hostname,
    "localhost",
    "Use the local test database",
  );
  const fixture = await createFixture();
  try {
    const sale = await insertSale(fixture, { paymentMethod: "CASH" });

    const noReason = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "ok",
      qrisReference: "RRN-H06",
      qrisPhotoKey: proofKey(),
    });
    assert.equal(noReason.status, 400, "reason under 5 chars is rejected");

    const noPhoto = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "Salah pilih metode bayar",
      qrisReference: "RRN-H06",
    });
    assert.equal(noPhoto.status, 400);
    assert.ok((await noPhoto.json()).fields?.qrisPhotoKey);

    const noReference = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "Salah pilih metode bayar",
      qrisPhotoKey: proofKey(),
    });
    assert.equal(noReference.status, 400);
    assert.ok((await noReference.json()).fields?.qrisReference);

    const wrongFolder = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "Salah pilih metode bayar",
      qrisReference: "RRN-H06",
      qrisPhotoKey: proofKey().replace(/^qris\//, "expenses/"),
    });
    assert.equal(wrongFolder.status, 400);

    const sameMethod = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "CASH",
      reason: "Metode tidak berubah",
      cashReceived: sale.total,
    });
    assert.equal(sameMethod.status, 400);

    const reference = "RRN-H06-4123";
    const photoKey = proofKey();
    const ok = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "Pelanggan ternyata bayar QRIS",
      qrisReference: reference,
      qrisPhotoKey: photoKey,
    });
    assert.equal(ok.status, 200);
    const payload = await ok.json();
    assert.equal(payload.transaction.paymentMethod, "QRIS");
    assert.equal(payload.transaction.qrisStatus, "PENDING");
    assert.equal(payload.transaction.cashReceived, sale.total);
    assert.equal(payload.transaction.changeAmount, 0);
    assert.equal(payload.transaction.originalPaymentMethod, "CASH");
    assert.equal(payload.transaction.paymentMethodChangeCount, 1);
    assert.equal(payload.totals.totalCashSales, 0);
    assert.equal(payload.totals.totalQrisSales, sale.total);

    const { rows: [row] } = await fixture.pool.query(
      `SELECT payment_method, qris_status, qris_reference, qris_photo_key,
              cash_received, change_amount, original_payment_method,
              payment_method_change_count, payment_method_changed_by_id,
              payment_method_change_reason, payment_method_changed_at
       FROM transactions WHERE id = $1::uuid`,
      [sale.id],
    );
    assert.equal(row.payment_method, "QRIS");
    assert.equal(row.qris_status, "PENDING");
    assert.equal(row.qris_reference, reference);
    assert.equal(row.qris_photo_key, photoKey);
    assert.equal(row.cash_received, sale.total);
    assert.equal(row.change_amount, 0);
    assert.equal(row.original_payment_method, "CASH");
    assert.equal(row.payment_method_change_count, 1);
    assert.equal(row.payment_method_changed_by_id, fixture.staffId);
    assert.equal(
      row.payment_method_change_reason,
      "Pelanggan ternyata bayar QRIS",
    );
    assert.ok(row.payment_method_changed_at);

    const { rows: [audit] } = await fixture.pool.query(
      `SELECT action, before, after FROM audit_logs
       WHERE entity_type = 'TRANSACTION' AND entity_id = $1
       ORDER BY created_at DESC LIMIT 1`,
      [sale.id],
    );
    assert.equal(audit.action, "TRANSACTION_PAYMENT_METHOD_CHANGE");
    assert.equal(audit.before.paymentMethod, "CASH");
    assert.equal(audit.after.paymentMethod, "QRIS");
    assert.equal(audit.after.qrisStatus, "PENDING");
    assert.equal(audit.after.paymentMethodChangeCount, 1);
    assert.equal(audit.after.paymentMethodChangedById, fixture.staffId);

    const { rows: [shift] } = await fixture.pool.query(
      `SELECT total_sales, total_cash_sales, total_qris_sales, total_transactions
       FROM shifts WHERE id = $1::uuid`,
      [fixture.shiftId],
    );
    assert.equal(shift.total_sales, sale.total);
    assert.equal(shift.total_cash_sales, 0);
    assert.equal(shift.total_qris_sales, sale.total);
    assert.equal(shift.total_transactions, 1);
  } finally {
    await destroyFixture(fixture);
  }
});

test("QRIS → CASH recalculates change, clears QRIS fields, and rejects verified QRIS", async () => {
  const fixture = await createFixture();
  try {
    const sale = await insertSale(fixture, {
      paymentMethod: "QRIS",
      total: 12_000,
    });
    const ok = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "CASH",
      reason: "Pelanggan membayar tunai",
      cashReceived: 20_000,
    });
    assert.equal(ok.status, 200);
    const payload = await ok.json();
    assert.equal(payload.transaction.paymentMethod, "CASH");
    assert.equal(payload.transaction.cashReceived, 20_000);
    assert.equal(payload.transaction.changeAmount, 8_000);
    assert.equal(payload.transaction.qrisStatus, null);
    assert.equal(payload.transaction.qrisReference, null);
    assert.equal(payload.transaction.qrisPhotoKey, null);
    assert.equal(payload.transaction.originalPaymentMethod, "QRIS");

    const { rows: [row] } = await fixture.pool.query(
      `SELECT payment_method, qris_status, qris_reference, qris_photo_key,
              qris_reviewed_at, qris_review_note, cash_received, change_amount,
              original_payment_method, payment_method_change_count
       FROM transactions WHERE id = $1::uuid`,
      [sale.id],
    );
    assert.equal(row.payment_method, "CASH");
    assert.equal(row.qris_status, null);
    assert.equal(row.qris_reference, null);
    assert.equal(row.qris_photo_key, null);
    assert.equal(row.qris_reviewed_at, null);
    assert.equal(row.qris_review_note, null);
    assert.equal(row.cash_received, 20_000);
    assert.equal(row.change_amount, 8_000);
    assert.equal(row.original_payment_method, "QRIS");
    assert.equal(row.payment_method_change_count, 1);

    const insufficient = await insertSale(fixture, {
      paymentMethod: "QRIS",
      total: 15_000,
    });
    const underpaid = await patchPaymentMethod(fixture, insufficient.id, {
      targetMethod: "CASH",
      reason: "Pelanggan membayar tunai",
      cashReceived: 10_000,
    });
    assert.equal(underpaid.status, 400);

    const verified = await insertSale(fixture, {
      paymentMethod: "QRIS",
      total: 9_000,
      qrisStatus: "VERIFIED",
    });
    const rejected = await patchPaymentMethod(fixture, verified.id, {
      targetMethod: "CASH",
      reason: "Pelanggan membayar tunai",
      cashReceived: 9_000,
    });
    assert.equal(rejected.status, 409);
    assert.match((await rejected.json()).error, /diverifikasi admin/i);
  } finally {
    await destroyFixture(fixture);
  }
});

test("correction older than 15 minutes is rejected without changing data", async () => {
  const fixture = await createFixture();
  try {
    const stale = await insertSale(fixture, {
      paymentMethod: "CASH",
      createdAt: new Date(Date.now() - 16 * 60 * 1000),
    });
    const response = await patchPaymentMethod(fixture, stale.id, {
      targetMethod: "QRIS",
      reason: "Terlambat mengoreksi",
      qrisReference: "RRN-LATE",
      qrisPhotoKey: proofKey(),
    });
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /15 menit/);

    const { rows: [row] } = await fixture.pool.query(
      `SELECT payment_method, payment_method_change_count
       FROM transactions WHERE id = $1::uuid`,
      [stale.id],
    );
    assert.equal(row.payment_method, "CASH");
    assert.equal(row.payment_method_change_count, 0);

    const { rows: [audit] } = await fixture.pool.query(
      "SELECT count(*)::int AS count FROM audit_logs WHERE entity_id = $1",
      [stale.id],
    );
    assert.equal(audit.count, 0);
  } finally {
    await destroyFixture(fixture);
  }
});

test("closed shift and another staff are rejected", async () => {
  const fixture = await createFixture();
  try {
    const sale = await insertSale(fixture, { paymentMethod: "CASH" });
    await fixture.pool.query(
      "UPDATE shifts SET status = 'CLOSED'::shift_status, settlement_status = 'PENDING'::settlement_status WHERE id = $1::uuid",
      [fixture.shiftId],
    );

    const closed = await patchPaymentMethod(fixture, sale.id, {
      targetMethod: "QRIS",
      reason: "Coba ubah saat shift tutup",
      qrisReference: "RRN-CLOSED",
      qrisPhotoKey: proofKey(),
    });
    assert.equal(closed.status, 409);

    await fixture.pool.query(
      "UPDATE shifts SET status = 'OPEN'::shift_status, settlement_status = NULL WHERE id = $1::uuid",
      [fixture.shiftId],
    );

    const otherStaff = await patchPaymentMethod(
      fixture,
      sale.id,
      {
        targetMethod: "QRIS",
        reason: "Coba ubah shift orang lain",
        qrisReference: "RRN-OTHER",
        qrisPhotoKey: proofKey(),
      },
      fixture.otherCookie,
    );
    assert.equal(otherStaff.status, 403);

    const { rows: [row] } = await fixture.pool.query(
      `SELECT payment_method, payment_method_change_count
       FROM transactions WHERE id = $1::uuid`,
      [sale.id],
    );
    assert.equal(row.payment_method, "CASH");
    assert.equal(row.payment_method_change_count, 0);
  } finally {
    await destroyFixture(fixture);
  }
});

test("shift cash/QRIS totals stay consistent after a correction", async () => {
  const fixture = await createFixture();
  try {
    const cash = await insertSale(fixture, {
      paymentMethod: "CASH",
      total: 10_000,
    });
    await insertSale(fixture, {
      paymentMethod: "QRIS",
      total: 5_000,
    });

    const response = await patchPaymentMethod(fixture, cash.id, {
      targetMethod: "QRIS",
      reason: "Konfirmasi dana QRIS masuk",
      qrisReference: "RRN-TOTAL",
      qrisPhotoKey: proofKey(),
    });
    assert.equal(response.status, 200);
    const payload = await response.json();
    assert.equal(payload.totals.totalSales, 15_000);
    assert.equal(payload.totals.totalCashSales, 0);
    assert.equal(payload.totals.totalQrisSales, 15_000);
    assert.equal(payload.totals.totalTransactions, 2);

    const { rows: [row] } = await fixture.pool.query(
      `SELECT
        total_sales,
        total_cash_sales,
        total_qris_sales,
        (SELECT coalesce(sum(total), 0) FROM transactions
          WHERE shift_id = $1::uuid AND status <> 'VOID') AS live_total,
        (SELECT coalesce(sum(total), 0) FROM transactions
          WHERE shift_id = $1::uuid AND status <> 'VOID'
            AND payment_method = 'CASH') AS live_cash,
        (SELECT coalesce(sum(total), 0) FROM transactions
          WHERE shift_id = $1::uuid AND status <> 'VOID'
            AND payment_method = 'QRIS') AS live_qris
       FROM shifts WHERE id = $1::uuid`,
      [fixture.shiftId],
    );
    assert.equal(row.total_sales, Number(row.live_total));
    assert.equal(row.total_cash_sales, Number(row.live_cash));
    assert.equal(row.total_qris_sales, Number(row.live_qris));
  } finally {
    await destroyFixture(fixture);
  }
});
