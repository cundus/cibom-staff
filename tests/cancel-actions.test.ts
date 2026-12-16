// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/cancel-actions.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { jakartaDateKey } from "../src/lib/format";
import { getReportShiftStats } from "../src/queries/reports";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

test("staff and admin can cancel pending expenses, but only on open shifts", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const otherStaffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  // Satu cabang hanya boleh punya satu shift OPEN.
  const otherBranchId = randomUUID();
  const shiftId = randomUUID();
  const otherShiftId = randomUUID();
  const ownExpenseId = randomUUID();
  const otherExpenseId = randomUUID();
  const approvedExpenseId = randomUUID();
  const closedExpenseId = randomUUID();

  async function cancel(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/expenses/${id}/cancel`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Cookie: auth } : {}),
      },
      body: JSON.stringify(body),
    });
  }
  async function staffCancel(
    shift: string,
    id: string,
    body: unknown,
    auth?: string,
  ) {
    return fetch(`${base}/api/shifts/${shift}/expenses/${id}/cancel`, {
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
      [otherStaffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Cancel QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Cancel QA'), ($2::uuid, 'Cancel QA 2')", [
      branchId,
      otherBranchId,
    ]);
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000), ($4,$5,$6,100000)",
      [shiftId, staffId, branchId, otherShiftId, otherStaffId, otherBranchId],
    );
    await pool.query(
      `INSERT INTO shift_expenses
        (id, shift_id, description, amount, status, reviewed_by_id, reviewed_at, review_note)
       VALUES ($1,$2,'Salah input QA',20000,'PENDING',null,null,null),
              ($3,$4,'Punya staff lain',15000,'PENDING',null,null,null),
              ($5,$2,'Sudah disetujui',10000,'APPROVED',$6,now(),'Sesuai'),
              ($7,$2,'Setelah tutup',5000,'PENDING',null,null,null)`,
      [
        ownExpenseId,
        shiftId,
        otherExpenseId,
        otherShiftId,
        approvedExpenseId,
        adminId,
        closedExpenseId,
      ],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Salah input nominal pengeluaran";

    assert.equal((await cancel(ownExpenseId, { reason })).status, 401);
    assert.equal(
      (await staffCancel(shiftId, ownExpenseId, { reason })).status,
      401,
      "missing auth is rejected",
    );
    assert.equal(
      (await staffCancel(
        otherShiftId,
        otherExpenseId,
        { reason },
        staff,
      )).status,
      403,
      "staff cannot cancel another staff's expense",
    );
    assert.equal(
      (await staffCancel(
        shiftId,
        ownExpenseId,
        { reason: "pendek" },
        staff,
      )).status,
      400,
    );

    const own = await staffCancel(shiftId, ownExpenseId, { reason }, staff);
    assert.equal(own.status, 200);
    assert.equal((await own.json()).expense.status, "CANCELLED");

    const { rows: [cancelled] } = await pool.query(
      "SELECT status, cancelled_at, cancelled_by_id, cancel_reason FROM shift_expenses WHERE id = $1",
      [ownExpenseId],
    );
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancelled_by_id, staffId);
    assert.equal(cancelled.cancel_reason, reason);
    assert.ok(cancelled.cancelled_at);

    const { rows: audits } = await pool.query(
      "SELECT action, before, after FROM audit_logs WHERE entity_id = $1",
      [ownExpenseId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "EXPENSE_CANCEL");
    assert.equal(audits[0].before.amount, 20_000);
    assert.equal(audits[0].after.status, "CANCELLED");

    assert.equal(
      (await staffCancel(shiftId, ownExpenseId, { reason }, staff)).status,
      409,
      "cancelling twice is rejected",
    );
    assert.equal(
      (await staffCancel(shiftId, approvedExpenseId, { reason }, staff)).status,
      409,
      "approved expense cannot be cancelled",
    );

    const adminCancel = await cancel(otherExpenseId, { reason }, admin);
    assert.equal(adminCancel.status, 200);

    const close = await fetch(`${base}/api/shifts/${shiftId}/close`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({ closingCash: 100_000 }),
    });
    assert.equal(close.status, 200);
    assert.equal(
      (await staffCancel(shiftId, closedExpenseId, { reason }, staff)).status,
      409,
      "expense on a closed shift cannot be cancelled",
    );

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    assert.ok((await auditPage.text()).includes("Batalkan pengeluaran"));
  } finally {
    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])",
      [[ownExpenseId, otherExpenseId, approvedExpenseId, closedExpenseId]],
    );
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = ANY($1::uuid[])", [
      [shiftId, otherShiftId],
    ]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [shiftId, otherShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = ANY($1::uuid[])", [[branchId, otherBranchId]]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, otherStaffId, adminId],
    ]);
    await pool.end();
  }
});

test("admin can cancel a wrongly opened empty shift and reports ignore it", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const staff2Id = randomUUID();
  const staff3Id = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const salesBranchId = randomUUID();
  const expenseBranchId = randomUUID();
  const shiftId = randomUUID();
  const closedShiftId = randomUUID();
  const salesShiftId = randomUUID();
  const expenseShiftId = randomUUID();
  const productId = randomUUID();
  const transactionId = randomUUID();
  const expenseId = randomUUID();

  async function cancel(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/shifts/${id}/cancel`, {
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
      [staff2Id, "STAFF_PENJUALAN"],
      [staff3Id, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Shift Cancel QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Shift Cancel QA'), ($2::uuid, 'Shift Cancel QA 2'), ($3::uuid, 'Shift Cancel QA 3')", [
      branchId,
      salesBranchId,
      expenseBranchId,
    ]);
    await pool.query(
      "INSERT INTO products (id, name, category, sell_price) VALUES ($1::uuid, 'Produk Cancel QA', 'Snack', 5000)",
      [productId],
    );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, closed_at)
       VALUES ($1,$2,$3,'CLOSED','PENDING',100000,100000,100000,0,now())`,
      [closedShiftId, staffId, branchId],
    );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [salesShiftId, staff2Id, salesBranchId],
    );
    await pool.query(
      "INSERT INTO transactions (id, shift_id, staff_id, branch_id, invoice_number, payment_method, total, cash_received) VALUES ($1,$2,$3,$4,'CANCEL-QA-TRX','CASH',5000,5000)",
      [transactionId, salesShiftId, staff2Id, salesBranchId],
    );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [expenseShiftId, staff3Id, expenseBranchId],
    );
    await pool.query(
      "INSERT INTO shift_expenses (id, shift_id, description, amount) VALUES ($1,$2,'Pengeluaran QA',5000)",
      [expenseId, expenseShiftId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Salah pilih cabang saat buka shift";

    assert.equal((await cancel(shiftId, { reason })).status, 401);
    assert.equal((await cancel(shiftId, { reason }, staff)).status, 403);
    assert.equal(
      (await cancel(shiftId, { reason: "pendek" }, admin)).status,
      400,
    );
    assert.equal(
      (await cancel(closedShiftId, { reason }, admin)).status,
      409,
      "closed shift cannot be cancelled",
    );
    assert.equal(
      (await cancel(salesShiftId, { reason }, admin)).status,
      409,
      "shift with a transaction cannot be cancelled",
    );
    assert.equal(
      (await cancel(expenseShiftId, { reason }, admin)).status,
      409,
      "shift with an expense cannot be cancelled",
    );

    const response = await cancel(shiftId, { reason }, admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).shift.status, "CANCELLED");

    const { rows: [cancelled] } = await pool.query(
      "SELECT status, cancelled_at, cancelled_by_id, cancel_reason FROM shifts WHERE id = $1",
      [shiftId],
    );
    assert.equal(cancelled.status, "CANCELLED");
    assert.equal(cancelled.cancelled_by_id, adminId);
    assert.equal(cancelled.cancel_reason, reason);

    const { rows: audits } = await pool.query(
      "SELECT action, before, after FROM audit_logs WHERE entity_id = $1",
      [shiftId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "SHIFT_CANCEL");
    assert.equal(audits[0].before.status, "OPEN");
    assert.equal(audits[0].after.status, "CANCELLED");

    assert.equal(
      (await cancel(shiftId, { reason }, admin)).status,
      409,
      "cancelling twice is rejected",
    );

    // Slot shift OPEN staff sudah bebas lagi.
    const replacementId = randomUUID();
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [replacementId, staffId, branchId],
    );
    await pool.query("DELETE FROM shifts WHERE id = $1", [replacementId]);

    const today = jakartaDateKey();
    const shiftCounts = await Promise.all(
      [branchId, salesBranchId, expenseBranchId].map(async (id) => {
        const stats = await getReportShiftStats({
          fromKey: today,
          toKey: today,
          branchId: id,
        });
        return stats.totalShifts;
      }),
    );
    assert.deepEqual(
      shiftCounts,
      [1, 1, 1],
      "cancelled shift is excluded from reports",
    );

    const detail = await fetch(`${base}/shifts/${shiftId}`, {
      headers: { Cookie: admin },
    });
    assert.equal(detail.status, 200);
    const html = await detail.text();
    assert.ok(html.includes("Shift dibatalkan"));
    assert.ok(html.includes(reason));

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    assert.ok((await auditPage.text()).includes("Batalkan shift"));
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE entity_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [
      expenseShiftId,
    ]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [
      salesShiftId,
    ]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [shiftId, closedShiftId, salesShiftId, expenseShiftId],
    ]);
    await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    await pool.query("DELETE FROM branches WHERE id = ANY($1::uuid[])", [[branchId, salesBranchId, expenseBranchId]]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, staff2Id, staff3Id, adminId],
    ]);
    await pool.end();
  }
});
