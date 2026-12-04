// Integration test H07 — membutuhkan DB lokal & `pnpm dev`:
// node --env-file=.env --import tsx --test tests/settlement-h1.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { parseTableParams } from "../src/lib/data-table";
import {
  listSettlementApprovals,
  SETTLEMENT_APPROVAL_SORT_KEYS,
} from "../src/queries/shifts";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

async function settle(id: string, body: unknown, auth: string) {
  return fetch(`${base}/api/admin/shifts/${id}/settlement`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: auth },
    body: JSON.stringify(body),
  });
}

async function reopen(id: string, body: unknown, auth: string) {
  return fetch(`${base}/api/admin/shifts/${id}/settlement/reopen`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Cookie: auth },
    body: JSON.stringify(body),
  });
}

test("setoran H+1 menyimpan tanggal uang diterima, audit log, reset reopen, dan antrian terlama", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const explicitShiftId = randomUUID();
  const defaultShiftId = randomUUID();
  const olderShiftId = randomUUID();
  const newestShiftId = randomUUID();

  try {
    for (const [id, role] of [
      [staffId, "STAFF_PENJUALAN"],
      [adminId, "ADMIN"],
    ]) {
      await pool.query(
        "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Setoran H07 QA', $1::text, 'unused', $2)",
        [id, role],
      );
    }
    await pool.query(
      "INSERT INTO branches (id, name) VALUES ($1::uuid, 'Setoran H07 QA')",
      [branchId],
    );

    const insertPending = (
      id: string,
      openedAt: string,
      closedAt: string,
    ) =>
      pool.query(
        `INSERT INTO shifts
           (id, staff_id, branch_id, status, settlement_status, opening_cash,
            closing_cash, expected_cash, cash_difference, opened_at, closed_at)
         VALUES ($1,$2,$3,'CLOSED','PENDING',100000,100000,100000,0,$4,$5)`,
        [id, staffId, branchId, openedAt, closedAt],
      );

    await insertPending(
      explicitShiftId,
      "2026-12-02T08:00:00+07:00",
      "2026-12-02T20:00:00+07:00",
    );
    await insertPending(
      defaultShiftId,
      "2026-12-03T08:00:00+07:00",
      "2026-12-03T20:00:00+07:00",
    );
    await insertPending(
      olderShiftId,
      "2026-11-30T08:00:00+07:00",
      "2026-11-30T20:00:00+07:00",
    );
    await insertPending(
      newestShiftId,
      "2026-12-04T08:00:00+07:00",
      "2026-12-04T20:00:00+07:00",
    );

    const admin = await cookie(adminId);

    // 1. Verifikasi dengan receivedDate eksplisit (H+1) tersimpan & tercatat.
    const explicit = await settle(
      explicitShiftId,
      { actualSettlement: 100_000, receivedDate: "2026-12-03" },
      admin,
    );
    assert.equal(explicit.status, 200);
    assert.equal(
      (await explicit.json()).settlement.settlementReceivedDate,
      "2026-12-02T17:00:00.000Z",
    );

    const { rows: [explicitRow] } = await pool.query(
      `SELECT settlement_status, actual_settlement, settled_at,
              to_char(settlement_received_date at time zone 'Asia/Jakarta', 'YYYY-MM-DD') AS received_key
         FROM shifts WHERE id = $1`,
      [explicitShiftId],
    );
    assert.equal(explicitRow.settlement_status, "VERIFIED");
    assert.equal(explicitRow.actual_settlement, 100_000);
    assert.ok(explicitRow.settled_at);
    assert.equal(explicitRow.received_key, "2026-12-03");

    const { rows: verifyAudits } = await pool.query(
      `SELECT action, before, after FROM audit_logs
        WHERE entity_id = $1 AND action = 'SETTLEMENT_VERIFY'`,
      [explicitShiftId],
    );
    assert.equal(verifyAudits.length, 1);
    assert.equal(verifyAudits[0].before.settlementReceivedDate, null);
    assert.equal(
      verifyAudits[0].after.settlementReceivedDate,
      "2026-12-02T17:00:00.000Z",
    );

    // Tampilan tab terverifikasi: tanggal shift vs uang diterima + badge H+1.
    const verifiedPage = await fetch(
      `${base}/admin/persetujuan/setoran?status=terverifikasi`,
      { headers: { Cookie: admin } },
    );
    assert.equal(verifiedPage.status, 200);
    const verifiedHtml = await verifiedPage.text();
    assert.ok(verifiedHtml.includes("Uang diterima"));
    assert.ok(verifiedHtml.includes("H+1"));

    // 2. Reopen mereset tanggal uang diterima ke null + audit before/after.
    const reason = "Tanggal uang diterima H07 salah input";
    const reopenResponse = await reopen(
      explicitShiftId,
      { reason },
      admin,
    );
    assert.equal(reopenResponse.status, 200);

    const { rows: [reopened] } = await pool.query(
      `SELECT settlement_status, settlement_received_date, settled_at
         FROM shifts WHERE id = $1`,
      [explicitShiftId],
    );
    assert.equal(reopened.settlement_status, "PENDING");
    assert.equal(reopened.settlement_received_date, null);
    assert.equal(reopened.settled_at, null);

    const { rows: reopenAudits } = await pool.query(
      `SELECT action, before, after FROM audit_logs
        WHERE entity_id = $1 AND action = 'SETTLEMENT_REOPEN'`,
      [explicitShiftId],
    );
    assert.equal(reopenAudits.length, 1);
    assert.equal(
      reopenAudits[0].before.settlementReceivedDate,
      "2026-12-02T17:00:00.000Z",
    );
    assert.equal(reopenAudits[0].after.settlementReceivedDate, null);

    // 3. Tanpa receivedDate, default otomatis `now`.
    const defaulted = await settle(
      defaultShiftId,
      { actualSettlement: 100_000 },
      admin,
    );
    assert.equal(defaulted.status, 200);

    const { rows: [defaultRow] } = await pool.query(
      "SELECT settlement_received_date FROM shifts WHERE id = $1",
      [defaultShiftId],
    );
    assert.ok(defaultRow.settlement_received_date);
    assert.ok(
      Math.abs(Date.now() - new Date(defaultRow.settlement_received_date).getTime()) <
        60_000,
      "received date defaults to now",
    );

    // 4. Antrian PENDING default diurutkan dari shift terlama.
    const state = parseTableParams(
      { size: "100" },
      {
        sortKeys: SETTLEMENT_APPROVAL_SORT_KEYS,
        defaultSort: { key: "closedAt", dir: "asc" },
      },
    );
    const { rows } = await listSettlementApprovals("PENDING", state);
    const ids = rows.map((row) => row.id);
    assert.ok(
      ids.indexOf(olderShiftId) >= 0 &&
        ids.indexOf(olderShiftId) < ids.indexOf(explicitShiftId),
      "shift terlama harus muncul sebelum shift yang lebih baru",
    );
    assert.ok(
      ids.indexOf(explicitShiftId) < ids.indexOf(newestShiftId),
      "shift 2 Desember harus muncul sebelum shift 4 Desember",
    );

    const queuePage = await fetch(`${base}/admin/persetujuan/setoran`, {
      headers: { Cookie: admin },
    });
    assert.equal(queuePage.status, 200);
    const queueHtml = await queuePage.text();
    assert.ok(queueHtml.includes("Belum disetor"));
  } finally {
    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])",
      [[explicitShiftId, defaultShiftId, olderShiftId, newestShiftId]],
    );
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      [explicitShiftId, defaultShiftId, olderShiftId, newestShiftId],
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
