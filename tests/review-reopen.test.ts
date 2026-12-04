// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/review-reopen.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

test("admin can reopen an expense decision before settlement verification", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const verifiedShiftId = randomUUID();
  const expenseId = randomUUID();
  const pendingExpenseId = randomUUID();
  const verifiedExpenseId = randomUUID();

  async function reopen(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/expenses/${id}/reopen`, {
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
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Review QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Review QA')", [
      branchId,
    ]);
    for (const [id, status, settlement, settled] of [
      [shiftId, "CLOSED", "PENDING", false],
      [verifiedShiftId, "CLOSED", "VERIFIED", true],
    ]) {
      await pool.query(
        `INSERT INTO shifts
          (id, staff_id, branch_id, status, settlement_status, opening_cash,
           closing_cash, expected_cash, cash_difference, actual_settlement,
           settled_by_id, settled_at, closed_at)
         VALUES ($1,$2,$3,$4,$5,100000,100000,100000,0,$6,$7,$8,now())`,
        [
          id,
          staffId,
          branchId,
          status,
          settlement,
          settled ? 100_000 : null,
          settled ? adminId : null,
          settled ? new Date() : null,
        ],
      );
    }
    await pool.query(
      `INSERT INTO shift_expenses
        (id, shift_id, description, amount, status, reviewed_by_id, reviewed_at, review_note)
       VALUES ($1,$2,'Beli es QA',20000,'APPROVED',$3,now(),'Sesuai bukti'),
              ($4,$2,'Beli gas QA',30000,'PENDING',null,null,null),
              ($5,$6,'Beli gas QA',30000,'APPROVED',$3,now(),'Sesuai bukti')`,
      [expenseId, shiftId, adminId, pendingExpenseId, verifiedExpenseId, verifiedShiftId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Bukti pembelian baru diterima";

    assert.equal((await reopen(expenseId, { reason })).status, 401);
    assert.equal((await reopen(expenseId, { reason }, staff)).status, 403);
    assert.equal(
      (await reopen(expenseId, { reason: "pendek" }, admin)).status,
      400,
    );
    assert.equal(
      (await reopen(pendingExpenseId, { reason }, admin)).status,
      409,
      "pending expense has no decision to reopen",
    );
    assert.equal(
      (await reopen(verifiedExpenseId, { reason }, admin)).status,
      409,
      "verified settlement blocks expense reopening",
    );

    const response = await reopen(expenseId, { reason }, admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).expense.reopenCount, 1);

    const { rows: [reopened] } = await pool.query(
      `SELECT status, reviewed_at, reviewed_by_id, review_note,
              review_reopen_count, review_reopen_reason
         FROM shift_expenses WHERE id = $1`,
      [expenseId],
    );
    assert.deepEqual(reopened, {
      status: "PENDING",
      reviewed_at: null,
      reviewed_by_id: null,
      review_note: null,
      review_reopen_count: 1,
      review_reopen_reason: reason,
    });

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [expenseId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "EXPENSE_REVIEW_REOPEN");
    assert.equal(audits[0].before.status, "APPROVED");
    assert.equal(audits[0].after.status, "PENDING");

    assert.equal(
      (await reopen(expenseId, { reason }, admin)).status,
      409,
      "reopening a pending expense is rejected",
    );

    const queue = await fetch(`${base}/admin/persetujuan/pengeluaran`, {
      headers: { Cookie: admin },
    });
    assert.equal(queue.status, 200);
    const queueHtml = await queue.text();
    assert.ok(queueHtml.includes(reason));
    assert.ok(queueHtml.includes("Dibuka kembali"));

    const review = await fetch(`${base}/api/admin/expenses/${expenseId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ decision: "REJECTED", note: "Bukti tidak cocok" }),
    });
    assert.equal(review.status, 200);
    const { rows: [rejected] } = await pool.query(
      "SELECT status, review_note FROM shift_expenses WHERE id = $1",
      [expenseId],
    );
    assert.deepEqual(rejected, {
      status: "REJECTED",
      review_note: "Bukti tidak cocok",
    });

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    assert.ok((await auditPage.text()).includes("Buka kembali pengeluaran"));
  } finally {
    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])",
      [[expenseId, pendingExpenseId, verifiedExpenseId]],
    );
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});

test("admin can reopen a QRIS reconciliation before settlement verification", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const verifiedShiftId = randomUUID();
  const qrisId = randomUUID();
  const pendingQrisId = randomUUID();
  const verifiedQrisId = randomUUID();

  async function reopen(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/transactions/${id}/qris/reopen`, {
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
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'QRIS QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'QRIS QA')", [
      branchId,
    ]);
    for (const [id, settlement, settled] of [
      [shiftId, "PENDING", false],
      [verifiedShiftId, "VERIFIED", true],
    ]) {
      await pool.query(
        `INSERT INTO shifts
          (id, staff_id, branch_id, status, settlement_status, opening_cash,
           closing_cash, expected_cash, cash_difference, actual_settlement,
           settled_by_id, settled_at, closed_at)
         VALUES ($1,$2,$3,'CLOSED',$4,100000,100000,100000,0,$5,$6,$7,now())`,
        [
          id,
          staffId,
          branchId,
          settlement,
          settled ? 100_000 : null,
          settled ? adminId : null,
          settled ? new Date() : null,
        ],
      );
    }
    for (const [id, shift, status, reviewed] of [
      [qrisId, shiftId, "VERIFIED", true],
      [pendingQrisId, shiftId, "PENDING", false],
      [verifiedQrisId, verifiedShiftId, "VERIFIED", true],
    ]) {
      await pool.query(
        `INSERT INTO transactions
          (id, shift_id, staff_id, branch_id, invoice_number, payment_method,
           total, cash_received, qris_reference, qris_status, qris_reviewed_by_id,
           qris_reviewed_at, qris_review_note)
         VALUES ($1,$2,$3,$4,$5,'QRIS',50000,50000,'RRN-QA',$6,$7,$8,'Sesuai mutasi')`,
        [
          id,
          shift,
          staffId,
          branchId,
          `QA-${id}`,
          status,
          reviewed ? adminId : null,
          reviewed ? new Date() : null,
        ],
      );
    }

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Mutasi masuk dengan nominal berbeda";

    assert.equal((await reopen(qrisId, { reason })).status, 401);
    assert.equal((await reopen(qrisId, { reason }, staff)).status, 403);
    assert.equal(
      (await reopen(qrisId, { reason: "pendek" }, admin)).status,
      400,
    );
    assert.equal(
      (await reopen(pendingQrisId, { reason }, admin)).status,
      409,
      "unreviewed QRIS has no decision to reopen",
    );
    assert.equal(
      (await reopen(verifiedQrisId, { reason }, admin)).status,
      409,
      "verified settlement blocks QRIS reopening",
    );

    const response = await reopen(qrisId, { reason }, admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).transaction.qrisStatus, "PENDING");

    const { rows: [reopened] } = await pool.query(
      `SELECT qris_status, qris_reviewed_at, qris_reviewed_by_id, qris_review_note,
              qris_reopen_count, qris_reopen_reason
         FROM transactions WHERE id = $1`,
      [qrisId],
    );
    assert.deepEqual(reopened, {
      qris_status: "PENDING",
      qris_reviewed_at: null,
      qris_reviewed_by_id: null,
      qris_review_note: null,
      qris_reopen_count: 1,
      qris_reopen_reason: reason,
    });

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [qrisId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "QRIS_REVIEW_REOPEN");
    assert.equal(audits[0].before.qrisStatus, "VERIFIED");
    assert.equal(audits[0].after.qrisStatus, "PENDING");

    assert.equal(
      (await reopen(qrisId, { reason }, admin)).status,
      409,
      "reopening a pending QRIS review is rejected",
    );

    const queue = await fetch(`${base}/admin/persetujuan/qris`, {
      headers: { Cookie: admin },
    });
    assert.equal(queue.status, 200);
    const queueHtml = await queue.text();
    assert.ok(queueHtml.includes(reason));
    assert.ok(queueHtml.includes("Dibuka kembali"));

    const review = await fetch(
      `${base}/api/admin/transactions/${qrisId}/qris`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ decision: "DISPUTED", note: "Dana tidak masuk" }),
      },
    );
    assert.equal(review.status, 200);
    const { rows: [disputed] } = await pool.query(
      "SELECT qris_status, qris_review_note FROM transactions WHERE id = $1",
      [qrisId],
    );
    assert.deepEqual(disputed, {
      qris_status: "DISPUTED",
      qris_review_note: "Dana tidak masuk",
    });

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    assert.ok(
      (await auditPage.text()).includes("Buka kembali rekonsiliasi QRIS"),
    );
  } finally {
    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::uuid[])",
      [[qrisId, pendingQrisId, verifiedQrisId]],
    );
    await pool.query("DELETE FROM transactions WHERE shift_id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [shiftId, verifiedShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
