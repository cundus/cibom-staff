// Requires a local database and `pnpm dev`:
// node --env-file=.env --import tsx --test tests/master-requests.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";
import { AUDIT_ACTIONS } from "../src/services/audit";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

test("staff mengajukan master, admin approve/reject, dan review ulang ditolak 409", async (t) => {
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

  const suffix = randomUUID().slice(0, 8);
  const adminId = randomUUID();
  const staffId = randomUUID();

  const productName = `Produk Ajuan ${suffix}`;
  const branchName = `Cabang Ajuan ${suffix}`;
  const rejectedBranchName = `Cabang Tolak ${suffix}`;

  let productRequestId: string | null = null;
  let branchRequestId: string | null = null;
  let createdProductId: string | null = null;

  try {
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'Admin Ajuan', $2, 'unused', 'ADMIN')`,
      [adminId, `admin_ajuan_${suffix}`],
    );
    await pool.query(
      `INSERT INTO users (id, name, username, password_hash, role)
       VALUES ($1::uuid, 'Staff Ajuan', $2, 'unused', 'STAFF_PENJUALAN')`,
      [staffId, `staff_ajuan_${suffix}`],
    );

    const admin = await cookie(adminId);
    const staff = await cookie(staffId);

    // 1. Staff tidak boleh lagi menambah master langsung.
    const directProduct = await fetch(`${base}/api/products`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        name: productName,
        category: "Gorengan",
        sellPrice: 5_000,
      }),
    });
    assert.equal(directProduct.status, 403);
    const directProductBody = await directProduct.json();
    assert.match(
      directProductBody.error,
      /Gunakan fitur Ajukan ke Admin/,
      "pesan 403 harus mengarahkan staff ke fitur pengajuan",
    );

    const directBranch = await fetch(`${base}/api/branches`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({ name: branchName, address: "Jl. Langsung" }),
    });
    assert.equal(directBranch.status, 403);

    // 2. Staff bisa mengajukan produk & cabang.
    const productRequestResponse = await fetch(`${base}/api/master-requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        type: "PRODUCT",
        name: productName,
        category: "Gorengan",
        sellPrice: 5_000,
        note: "Banyak pembeli menanyakan",
      }),
    });
    assert.equal(productRequestResponse.status, 201);
    const productRequestBody = await productRequestResponse.json();
    productRequestId = productRequestBody.request.id as string;
    assert.ok(productRequestId);

    const branchRequestResponse = await fetch(`${base}/api/master-requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: staff },
      body: JSON.stringify({
        type: "BRANCH",
        name: rejectedBranchName,
        address: "Jl. Tolak No. 1",
      }),
    });
    assert.equal(branchRequestResponse.status, 201);
    const branchRequestBody = await branchRequestResponse.json();
    branchRequestId = branchRequestBody.request.id as string;
    assert.ok(branchRequestId);

    const { rows: pendingRows } = await pool.query(
      `SELECT id, type, status, payload, requested_by_id
         FROM master_requests
        WHERE id = ANY($1::uuid[])
        ORDER BY type`,
      [[productRequestId, branchRequestId]],
    );
    assert.equal(pendingRows.length, 2);
    for (const row of pendingRows) {
      assert.equal(row.status, "PENDING");
      assert.equal(row.requested_by_id, staffId);
    }
    const productRow = pendingRows.find((row) => row.type === "PRODUCT");
    assert.deepEqual(productRow.payload, {
      name: productName,
      category: "Gorengan",
      sellPrice: 5_000,
      note: "Banyak pembeli menanyakan",
    });

    const { rows: createAudits } = await pool.query(
      `SELECT action FROM audit_logs
        WHERE entity_id = ANY($1::text[])
          AND action = $2`,
      [[productRequestId, branchRequestId], AUDIT_ACTIONS.MASTER_REQUEST_CREATE],
    );
    assert.equal(createAudits.length, 2);

    // 3. Admin menyetujui produk sambil mengoreksi harga & mengisi HPP.
    const approveResponse = await fetch(
      `${base}/api/admin/master-requests/${productRequestId}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          decision: "APPROVED",
          sellPrice: 8_000,
          hpp: 3_500,
          note: "Harga resmi disesuaikan",
        }),
      },
    );
    assert.equal(approveResponse.status, 200);
    const approveBody = await approveResponse.json();
    createdProductId = approveBody.product.id as string;
    assert.ok(createdProductId);

    const { rows: [createdProduct] } = await pool.query(
      "SELECT name, category, sell_price, hpp FROM products WHERE id = $1",
      [createdProductId],
    );
    assert.deepEqual(createdProduct, {
      name: productName,
      category: "Gorengan",
      sell_price: 8_000,
      hpp: 3_500,
    });

    const { rows: [approvedRequest] } = await pool.query(
      `SELECT status, reviewed_by_id, reviewed_at, review_note, created_entity_id
         FROM master_requests WHERE id = $1`,
      [productRequestId],
    );
    assert.equal(approvedRequest.status, "APPROVED");
    assert.equal(approvedRequest.reviewed_by_id, adminId);
    assert.ok(approvedRequest.reviewed_at);
    assert.equal(approvedRequest.review_note, "Harga resmi disesuaikan");
    assert.equal(approvedRequest.created_entity_id, createdProductId);

    const { rows: approveAudits } = await pool.query(
      `SELECT action, entity_type FROM audit_logs
        WHERE entity_id = ANY($1::text[])
        ORDER BY action`,
      [[productRequestId, createdProductId]],
    );
    assert.ok(
      approveAudits.some(
        (row) =>
          row.action === AUDIT_ACTIONS.PRODUCT_CREATE &&
          row.entity_type === "PRODUCT",
      ),
      "produk baru harus tercatat di audit log",
    );
    assert.ok(
      approveAudits.some(
        (row) =>
          row.action === AUDIT_ACTIONS.MASTER_REQUEST_APPROVE &&
          row.entity_type === "MASTER_REQUEST",
      ),
      "keputusan approve harus tercatat di audit log",
    );

    // 4. Admin menolak pengajuan cabang dengan alasan.
    const rejectResponse = await fetch(
      `${base}/api/admin/master-requests/${branchRequestId}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({
          decision: "REJECTED",
          note: "Cabang serupa sudah terdaftar",
        }),
      },
    );
    assert.equal(rejectResponse.status, 200);

    const { rows: [rejectedRequest] } = await pool.query(
      `SELECT status, reviewed_by_id, reviewed_at, review_note, created_entity_id
         FROM master_requests WHERE id = $1`,
      [branchRequestId],
    );
    assert.equal(rejectedRequest.status, "REJECTED");
    assert.equal(rejectedRequest.reviewed_by_id, adminId);
    assert.ok(rejectedRequest.reviewed_at);
    assert.equal(rejectedRequest.review_note, "Cabang serupa sudah terdaftar");
    assert.equal(rejectedRequest.created_entity_id, null);

    const { rows: rejectedBranches } = await pool.query(
      "SELECT id FROM branches WHERE name = $1",
      [rejectedBranchName],
    );
    assert.equal(
      rejectedBranches.length,
      0,
      "penolakan tidak boleh membuat cabang baru",
    );

    const { rows: rejectAudits } = await pool.query(
      `SELECT action FROM audit_logs
        WHERE entity_id = $1 AND action = $2`,
      [branchRequestId, AUDIT_ACTIONS.MASTER_REQUEST_REJECT],
    );
    assert.equal(rejectAudits.length, 1);

    // 5. Pengajuan yang sudah diproses tidak bisa direview ulang.
    const reapprove = await fetch(
      `${base}/api/admin/master-requests/${productRequestId}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ decision: "APPROVED" }),
      },
    );
    assert.equal(reapprove.status, 409);

    const rereject = await fetch(
      `${base}/api/admin/master-requests/${branchRequestId}/review`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: admin },
        body: JSON.stringify({ decision: "REJECTED", note: "Ulangi tolak" }),
      },
    );
    assert.equal(rereject.status, 409);
  } finally {
    const requestIds = [productRequestId, branchRequestId].filter(
      (id): id is string => Boolean(id),
    );
    const auditEntityIds = [...requestIds];
    if (createdProductId) auditEntityIds.push(createdProductId);

    await pool.query(
      "DELETE FROM audit_logs WHERE entity_id = ANY($1::text[])",
      [auditEntityIds],
    );
    if (requestIds.length > 0) {
      await pool.query(
        "DELETE FROM master_requests WHERE id = ANY($1::uuid[])",
        [requestIds],
      );
    }
    await pool.query("DELETE FROM products WHERE name = $1", [productName]);
    await pool.query("DELETE FROM branches WHERE name = $1", [rejectedBranchName]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [adminId, staffId],
    ]);
    await pool.end();
  }
});
