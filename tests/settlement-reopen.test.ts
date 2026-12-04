// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/settlement-reopen.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

test("admin can reopen a verified settlement, then verify it again with a correction", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const verifiedShiftId = randomUUID();
  const pendingShiftId = randomUUID();
  const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

  async function cookie(id: string) {
    const jwt = await new SignJWT({ sub: id, ver: 0 })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("10m")
      .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
    return `cibom_session=${jwt}`;
  }
  async function reopen(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/shifts/${id}/settlement/reopen`, {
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
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Setoran QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Setoran QA')", [
      branchId,
    ]);
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, actual_settlement, settled_by_id, settled_at, closed_at)
       VALUES ($1,$2,$3,'CLOSED','VERIFIED',100000,100000,100000,0,120000,$4,now(),now())`,
      [verifiedShiftId, staffId, branchId, adminId],
    );
    await pool.query(
      `INSERT INTO shifts
        (id, staff_id, branch_id, status, settlement_status, opening_cash, closing_cash,
         expected_cash, cash_difference, closed_at)
       VALUES ($1,$2,$3,'CLOSED','PENDING',100000,100000,100000,0,now())`,
      [pendingShiftId, staffId, branchId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Nominal setoran salah input Rp 20.000";

    assert.equal((await reopen(verifiedShiftId, { reason })).status, 401);
    assert.equal((await reopen(verifiedShiftId, { reason }, staff)).status, 403);
    assert.equal(
      (await reopen(verifiedShiftId, { reason: "pendek" }, admin)).status,
      400,
    );
    assert.equal(
      (await reopen(pendingShiftId, { reason }, admin)).status,
      409,
      "settlement that is not verified cannot be reopened",
    );

    const response = await reopen(verifiedShiftId, { reason }, admin);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).settlement.reopenCount, 1);

    const { rows: [reopened] } = await pool.query(
      `SELECT settlement_status, actual_settlement, settled_at, settled_by_id,
              settlement_reopen_count, settlement_reopen_reason
         FROM shifts WHERE id = $1`,
      [verifiedShiftId],
    );
    assert.deepEqual(reopened, {
      settlement_status: "PENDING",
      actual_settlement: null,
      settled_at: null,
      settled_by_id: null,
      settlement_reopen_count: 1,
      settlement_reopen_reason: reason,
    });

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [verifiedShiftId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "SETTLEMENT_REOPEN");
    assert.equal(audits[0].reason, reason);
    assert.equal(audits[0].before.actualSettlement, 120_000);
    assert.equal(audits[0].before.finalObligation, 100_000);
    assert.equal(audits[0].after.settlementStatus, "PENDING");

    assert.equal(
      (await reopen(verifiedShiftId, { reason }, admin)).status,
      409,
      "reopening twice is rejected",
    );

    const queue = await fetch(`${base}/admin/persetujuan/setoran`, {
      headers: { Cookie: admin },
    });
    assert.equal(queue.status, 200);
    const queueHtml = await queue.text();
    assert.ok(queueHtml.includes(reason));
    assert.ok(queueHtml.includes("Dibuka kembali"));

    const verify = await fetch(
      `${base}/api/admin/shifts/${verifiedShiftId}/settlement`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ actualSettlement: 100_000 }),
      },
    );
    assert.equal(verify.status, 200);
    const { rows: [reverified] } = await pool.query(
      "SELECT settlement_status, actual_settlement, settlement_reopen_count FROM shifts WHERE id = $1",
      [verifiedShiftId],
    );
    assert.deepEqual(reverified, {
      settlement_status: "VERIFIED",
      actual_settlement: 100_000,
      settlement_reopen_count: 1,
    });

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    const html = await auditPage.text();
    assert.ok(html.includes("Buka kembali setoran"));
    assert.ok(html.includes(reason));
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])", [
      [verifiedShiftId, pendingShiftId],
    ]);
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [verifiedShiftId, pendingShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
