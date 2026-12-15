// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/force-close-shift.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { forceCloseShiftSchema } from "../src/lib/validation";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

test("force-close shift schema validates cash, stock, and reason", () => {
  const reason = "Staff berhenti mendadak dan tidak bisa menutup shift";

  assert.equal(
    forceCloseShiftSchema.safeParse({ closingCash: 110_000, reason }).success,
    true,
  );
  assert.equal(
    forceCloseShiftSchema.safeParse({
      closingCash: 110_000,
      reason,
      notes: "  Kas dihitung admin  ",
      stockCounts: [{ shiftStockId: randomUUID(), physicalStock: 8 }],
    }).success,
    true,
  );
  assert.equal(
    forceCloseShiftSchema.safeParse({ closingCash: 110_000, reason: "pendek" })
      .success,
    false,
    "reason must be at least 10 characters",
  );
  assert.equal(
    forceCloseShiftSchema.safeParse({ closingCash: -1, reason }).success,
    false,
    "closing cash cannot be negative",
  );
});

test("staff can be deactivated with an open shift, and admin can force-close it", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const transactionId = randomUUID();
  const staffUsername = `fcstaff${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const adminUsername = `fcadmin${randomUUID().replace(/-/g, "").slice(0, 8)}`;

  async function forceClose(id: string, body: unknown, auth?: string) {
    return fetch(`${base}/api/admin/shifts/${id}/force-close`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(auth ? { Cookie: auth } : {}),
      },
      body: JSON.stringify(body),
    });
  }

  try {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Force Close Staff', $2, 'unused', 'STAFF_PENJUALAN')",
      [staffId, staffUsername],
    );
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Force Close Admin', $2, 'unused', 'ADMIN')",
      [adminId, adminUsername],
    );
    await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, 'Force Close QA')", [
      branchId,
    ]);
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock, sold_qty)
       VALUES ($1,$2,'Produk Force Close QA','Snack',5000,10,2)`,
      [stockId, shiftId],
    );
    await pool.query(
      `INSERT INTO transactions
        (id, shift_id, staff_id, branch_id, invoice_number, payment_method, total,
         cash_received, change_amount)
       VALUES ($1,$2,$3,$4,'FORCE-CLOSE-QA-TRX','CASH',10000,10000,0)`,
      [transactionId, shiftId, staffId, branchId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const reason = "Staff berhenti mendadak dan tidak bisa menutup shift";

    assert.equal((await forceClose(shiftId, { reason })).status, 401);
    assert.equal(
      (await forceClose(shiftId, { reason }, staff)).status,
      403,
      "only admin can force-close a shift",
    );
    assert.equal(
      (await forceClose(shiftId, { reason: "pendek" }, admin)).status,
      400,
      "short reason is rejected",
    );

    // Menonaktifkan staff harus langsung berhasil walau shift masih OPEN.
    const deactivate = await fetch(`${base}/api/admin/staff/${staffId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({
        name: "Force Close Staff",
        username: staffUsername,
        isActive: false,
      }),
    });
    assert.equal(deactivate.status, 200);
    const { rows: [deactivated] } = await pool.query(
      "SELECT is_active, session_version FROM users WHERE id = $1",
      [staffId],
    );
    assert.deepEqual(deactivated, {
      is_active: false,
      session_version: 1,
    });
    const { rows: [stillOpen] } = await pool.query(
      "SELECT status FROM shifts WHERE id = $1",
      [shiftId],
    );
    assert.equal(stillOpen.status, "OPEN", "shift stays open after deactivation");

    const excessive = await forceClose(
      shiftId,
      {
        closingCash: 110_000,
        stockCounts: [{ shiftStockId: stockId, physicalStock: 1_000 }],
        reason,
      },
      admin,
    );
    assert.equal(excessive.status, 400, "retur melebihi sisa ditolak");

    const response = await forceClose(
      shiftId,
      {
        closingCash: 110_000,
        stockCounts: [{ shiftStockId: stockId, physicalStock: 8 }],
        notes: "Kas dan stok dihitung admin",
        reason,
      },
      admin,
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.shift.status, "CLOSED");
    assert.equal(body.shift.expectedCash, 110_000);
    assert.equal(body.shift.cashDifference, 0);

    const { rows: [closed] } = await pool.query(
      `SELECT status, settlement_status, closed_at, closing_cash, expected_cash,
              cash_difference, total_sales, total_cash_sales, total_qris_sales,
              total_transactions, force_closed_at, force_closed_by_id,
              force_close_reason, notes
         FROM shifts WHERE id = $1`,
      [shiftId],
    );
    assert.equal(closed.status, "CLOSED");
    assert.equal(closed.settlement_status, "PENDING");
    assert.ok(closed.closed_at);
    assert.equal(closed.closing_cash, 110_000);
    assert.equal(closed.expected_cash, 110_000);
    assert.equal(closed.cash_difference, 0);
    assert.equal(closed.total_sales, 10_000);
    assert.equal(closed.total_cash_sales, 10_000);
    assert.equal(closed.total_qris_sales, 0);
    assert.equal(closed.total_transactions, 1);
    assert.ok(closed.force_closed_at);
    assert.equal(closed.force_closed_by_id, adminId);
    assert.equal(closed.force_close_reason, reason);
    assert.equal(closed.notes, "Kas dan stok dihitung admin");

    const { rows: [stock] } = await pool.query(
      "SELECT physical_stock FROM shift_stock WHERE id = $1",
      [stockId],
    );
    assert.equal(stock.physical_stock, 8);

    const { rows: audits } = await pool.query(
      "SELECT action, reason, before, after FROM audit_logs WHERE entity_id = $1",
      [shiftId],
    );
    assert.equal(audits.length, 1);
    assert.equal(audits[0].action, "SHIFT_FORCE_CLOSE");
    assert.equal(audits[0].reason, reason);
    assert.equal(audits[0].before.status, "OPEN");
    assert.equal(audits[0].after.status, "CLOSED");
    assert.equal(audits[0].after.settlementStatus, "PENDING");
    assert.equal(audits[0].after.forceCloseReason, reason);

    assert.equal(
      (await forceClose(shiftId, { closingCash: 110_000, reason }, admin)).status,
      409,
      "an already-closed shift cannot be force-closed again",
    );

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    const html = await auditPage.text();
    assert.ok(html.includes("Tutup paksa shift"));
    assert.ok(html.includes(reason));

    // Reopen shift harus membersihkan jejak tutup paksa.
    const reopenReason = "Koreksi setelah tutup paksa";
    const reopen = await fetch(`${base}/api/admin/shifts/${shiftId}/reopen`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({ reason: reopenReason }),
    });
    assert.equal(reopen.status, 200);
    const { rows: [reopened] } = await pool.query(
      `SELECT status, force_closed_at, force_closed_by_id, force_close_reason
         FROM shifts WHERE id = $1`,
      [shiftId],
    );
    assert.deepEqual(reopened, {
      status: "OPEN",
      force_closed_at: null,
      force_closed_by_id: null,
      force_close_reason: null,
    });
  } finally {
    await pool.query("DELETE FROM audit_logs WHERE entity_id = $1", [shiftId]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
