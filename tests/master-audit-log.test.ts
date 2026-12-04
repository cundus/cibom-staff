// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/master-audit-log.test.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from "../src/services/audit";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

const auditPageSource = readFileSync(
  new URL("../src/app/(app)/admin/audit/page.tsx", import.meta.url),
  "utf8",
);

function labelsBlock(name: "ACTION_LABELS" | "ENTITY_LABELS") {
  const start = auditPageSource.indexOf(`const ${name}`);
  assert.notEqual(start, -1, `${name} must exist in the audit page`);
  const end = auditPageSource.indexOf("};", start);
  assert.notEqual(end, -1, `${name} must be a closed object literal`);
  return auditPageSource.slice(start, end);
}

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

function assertNoPassword(
  payload: Record<string, unknown>,
  plaintextPassword?: string,
) {
  const keys = Object.keys(payload).map((key) => key.toLowerCase());
  assert.ok(!keys.includes("password"), "audit payload must not contain password");
  assert.ok(
    !keys.includes("passwordhash"),
    "audit payload must not contain passwordHash",
  );

  const serialized = JSON.stringify(payload).toLowerCase();
  assert.ok(!serialized.includes("passwordhash"));
  assert.ok(!serialized.includes("$2a$"), "audit payload must not contain a bcrypt hash");
  assert.ok(!serialized.includes("$2b$"), "audit payload must not contain a bcrypt hash");
  if (plaintextPassword) {
    assert.ok(!serialized.includes(plaintextPassword.toLowerCase()));
  }
}

test("audit constants and audit page labels stay in sync", () => {
  const actionLabels = labelsBlock("ACTION_LABELS");
  for (const action of Object.values(AUDIT_ACTIONS)) {
    assert.ok(
      new RegExp(`\\b${action}:\\s*"`).test(actionLabels),
      `${action} needs an Indonesian ACTION_LABELS entry`,
    );
  }

  const entityLabels = labelsBlock("ENTITY_LABELS");
  for (const entityType of Object.values(AUDIT_ENTITY_TYPES)) {
    assert.ok(
      new RegExp(`\\b${entityType}:\\s*"`).test(entityLabels),
      `${entityType} needs an Indonesian ENTITY_LABELS entry`,
    );
  }

  for (const route of [
    '"/admin/staff"',
    '"/admin/produk"',
    '"/admin/cabang"',
    '"/admin/kategori-pengeluaran"',
  ]) {
    assert.ok(
      auditPageSource.includes(route),
      `entityHref must link to ${route}`,
    );
  }
});

test("master data and staff mutations write append-only audit logs", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const suffix = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const staffId = randomUUID();
  const branchId = randomUUID();
  const productId = randomUUID();
  const categoryId = randomUUID();
  let createdStaffId: string | null = null;

  const branchName = `Cabang Audit ${suffix}`;
  const productName = `Produk Audit ${suffix}`;
  const categoryName = `Kategori Audit ${suffix}`;
  const staffUsername = `staff_audit_${suffix}`;
  const newStaffUsername = `staff_baru_${suffix}`;
  const createPassword = "RahasiaQA123";
  const resetPassword = "RahasiaQA456";

  async function auditRows(entityId: string) {
    const { rows } = await pool.query(
      `SELECT actor_id, action, entity_type, entity_id, reason, before, after
         FROM audit_logs
        WHERE entity_id = $1
        ORDER BY created_at`,
      [entityId],
    );
    return rows;
  }

  try {
    for (const [id, username, role] of [
      [adminId, `admin_audit_${suffix}`, "ADMIN"],
      [staffId, staffUsername, "STAFF_PENJUALAN"],
    ]) {
      await pool.query(
        `INSERT INTO users (id, name, username, password_hash, role)
         VALUES ($1::uuid, 'Audit QA', $2, 'unused', $3)`,
        [id, username, role],
      );
    }
    await pool.query(
      "INSERT INTO branches (id, name, address) VALUES ($1::uuid, $2, 'Jl. Lama')",
      [branchId, branchName],
    );
    await pool.query(
      `INSERT INTO products (id, name, category, sell_price)
       VALUES ($1::uuid, $2, 'Snack', 5000)`,
      [productId, productName],
    );
    await pool.query(
      `INSERT INTO expense_categories (id, name, max_amount, sort_order)
       VALUES ($1::uuid, $2, 50000, 1)`,
      [categoryId, categoryName],
    );

    const admin = await cookie(adminId);

    const productResponse = await fetch(
      `${base}/api/admin/products/${productId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          name: productName,
          category: "Minuman",
          sellPrice: 7500,
          isActive: true,
        }),
      },
    );
    assert.equal(productResponse.status, 200);
    const productAudits = await auditRows(productId);
    assert.equal(productAudits.length, 1);
    assert.equal(productAudits[0].actor_id, adminId);
    assert.equal(productAudits[0].action, AUDIT_ACTIONS.PRODUCT_UPDATE);
    assert.equal(productAudits[0].entity_type, AUDIT_ENTITY_TYPES.PRODUCT);
    assert.equal(productAudits[0].reason, "Ubah data produk");
    assert.deepEqual(productAudits[0].before, {
      name: productName,
      category: "Snack",
      sellPrice: 5000,
      hpp: 0,
      isActive: true,
    });
    assert.deepEqual(productAudits[0].after, {
      name: productName,
      category: "Minuman",
      sellPrice: 7500,
      hpp: 0,
      isActive: true,
    });

    const branchResponse = await fetch(
      `${base}/api/admin/branches/${branchId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          name: branchName,
          address: "Jl. Baru No. 2",
          isActive: true,
        }),
      },
    );
    assert.equal(branchResponse.status, 200);
    const branchAudits = await auditRows(branchId);
    assert.equal(branchAudits.length, 1);
    assert.equal(branchAudits[0].actor_id, adminId);
    assert.equal(branchAudits[0].action, AUDIT_ACTIONS.BRANCH_UPDATE);
    assert.equal(branchAudits[0].entity_type, AUDIT_ENTITY_TYPES.BRANCH);
    assert.equal(branchAudits[0].reason, "Ubah data cabang");
    assert.deepEqual(branchAudits[0].before, {
      name: branchName,
      address: "Jl. Lama",
      isActive: true,
    });
    assert.deepEqual(branchAudits[0].after, {
      name: branchName,
      address: "Jl. Baru No. 2",
      isActive: true,
    });

    const categoryResponse = await fetch(
      `${base}/api/admin/expense-categories/${categoryId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          name: categoryName,
          maxAmount: 150000,
          sortOrder: 5,
          isActive: true,
        }),
      },
    );
    assert.equal(categoryResponse.status, 200);
    const categoryAudits = await auditRows(categoryId);
    assert.equal(categoryAudits.length, 1);
    assert.equal(categoryAudits[0].actor_id, adminId);
    assert.equal(
      categoryAudits[0].action,
      AUDIT_ACTIONS.EXPENSE_CATEGORY_UPDATE,
    );
    assert.equal(
      categoryAudits[0].entity_type,
      AUDIT_ENTITY_TYPES.EXPENSE_CATEGORY,
    );
    assert.equal(categoryAudits[0].reason, "Ubah kategori pengeluaran");
    assert.deepEqual(categoryAudits[0].before, {
      name: categoryName,
      maxAmount: 50000,
      requireReceiptPhoto: false,
      sortOrder: 1,
      isActive: true,
    });
    assert.deepEqual(categoryAudits[0].after, {
      name: categoryName,
      maxAmount: 150000,
      requireReceiptPhoto: false,
      sortOrder: 5,
      isActive: true,
    });

    const createStaffResponse = await fetch(`${base}/api/admin/staff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: admin },
      body: JSON.stringify({
        name: "Staff Audit Baru",
        username: newStaffUsername,
        email: `${newStaffUsername}@example.test`,
        password: createPassword,
      }),
    });
    assert.equal(createStaffResponse.status, 201);
    const createStaffBody = await createStaffResponse.json();
    createdStaffId = createStaffBody.staff.id;
    assert.ok(createdStaffId);

    const createAudits = await auditRows(createdStaffId!);
    assert.equal(createAudits.length, 1);
    assert.equal(createAudits[0].actor_id, adminId);
    assert.equal(createAudits[0].action, AUDIT_ACTIONS.STAFF_CREATE);
    assert.equal(createAudits[0].entity_type, AUDIT_ENTITY_TYPES.STAFF);
    assert.equal(createAudits[0].reason, "Tambah akun staff");
    assert.deepEqual(createAudits[0].before, {});
    assert.deepEqual(createAudits[0].after, {
      name: "Staff Audit Baru",
      username: newStaffUsername,
      email: `${newStaffUsername}@example.test`,
      phone: null,
      isActive: true,
      role: "STAFF_PENJUALAN",
    });
    assertNoPassword(createAudits[0].before, createPassword);
    assertNoPassword(createAudits[0].after, createPassword);

    const updateStaffResponse = await fetch(
      `${base}/api/admin/staff/${staffId}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          name: "Staff Audit Diubah",
          username: staffUsername,
          email: `ubah_${suffix}@example.test`,
          phone: "081234567890",
          password: resetPassword,
          isActive: true,
        }),
      },
    );
    assert.equal(updateStaffResponse.status, 200);
    const { rows: [updatedStaff] } = await pool.query(
      "SELECT session_version FROM users WHERE id = $1",
      [staffId],
    );
    assert.equal(updatedStaff.session_version, 1);

    const updateAudits = await auditRows(staffId);
    assert.equal(updateAudits.length, 1);
    assert.equal(updateAudits[0].actor_id, adminId);
    assert.equal(updateAudits[0].action, AUDIT_ACTIONS.STAFF_UPDATE);
    assert.equal(updateAudits[0].entity_type, AUDIT_ENTITY_TYPES.STAFF);
    assert.equal(updateAudits[0].reason, "Reset password & ubah data staff");
    assert.deepEqual(updateAudits[0].before, {
      name: "Audit QA",
      username: staffUsername,
      email: null,
      phone: null,
      isActive: true,
      sessionVersion: 0,
      passwordChanged: false,
      role: "STAFF_PENJUALAN",
    });
    assert.deepEqual(updateAudits[0].after, {
      name: "Staff Audit Diubah",
      username: staffUsername,
      email: `ubah_${suffix}@example.test`,
      phone: "6281234567890",
      isActive: true,
      sessionVersion: 1,
      passwordChanged: true,
      role: "STAFF_PENJUALAN",
    });
    assertNoPassword(updateAudits[0].before, resetPassword);
    assertNoPassword(updateAudits[0].after, resetPassword);

    const revokeResponse = await fetch(
      `${base}/api/admin/staff/${staffId}/sessions`,
      { method: "DELETE", headers: { Cookie: admin } },
    );
    assert.equal(revokeResponse.status, 200);

    const { rows: [revokedStaff] } = await pool.query(
      "SELECT session_version FROM users WHERE id = $1",
      [staffId],
    );
    assert.equal(revokedStaff.session_version, 2);

    const revokeAudits = (await auditRows(staffId)).filter(
      (row) => row.action === AUDIT_ACTIONS.STAFF_SESSIONS_REVOKE,
    );
    assert.equal(revokeAudits.length, 1);
    assert.equal(revokeAudits[0].actor_id, adminId);
    assert.equal(revokeAudits[0].entity_type, AUDIT_ENTITY_TYPES.STAFF);
    assert.equal(revokeAudits[0].reason, "Cabut semua sesi staff");
    assert.deepEqual(revokeAudits[0].before, { sessionVersion: 1 });
    assert.deepEqual(revokeAudits[0].after, { sessionVersion: 2 });

    const auditPage = await fetch(`${base}/admin/audit`, {
      headers: { Cookie: admin },
    });
    assert.equal(auditPage.status, 200);
    const auditPageHtml = await auditPage.text();
    for (const label of [
      "Ubah produk",
      "Ubah cabang",
      "Ubah kategori pengeluaran",
      "Tambah akun staff",
      "Cabut sesi staff",
    ]) {
      assert.ok(auditPageHtml.includes(label), `audit page must show ${label}`);
    }
  } finally {
    const entityIds = [
      productId,
      branchId,
      categoryId,
      staffId,
      createdStaffId,
    ].filter((id): id is string => Boolean(id));

    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])",
      [entityIds],
    );
    if (createdStaffId) {
      await pool.query("DELETE FROM users WHERE id = $1", [createdStaffId]);
    }
    await pool.query("DELETE FROM products WHERE id = $1", [productId]);
    await pool.query("DELETE FROM expense_categories WHERE id = $1", [
      categoryId,
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [adminId, staffId],
    ]);
    await pool.end();
  }
});
