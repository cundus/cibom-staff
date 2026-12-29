// Integration test H03 — membutuhkan DB lokal & `pnpm dev`:
// node --env-file=.env --import tsx --test tests/stock-allocation.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { SignJWT } from "jose";
import {
  openShiftSchema,
  stockAllocationCancelSchema,
  stockAllocationCorrectSchema,
  stockAllocationCreateSchema,
  stockAllocationOverrideSchema,
  stockAllocationResolveSchema,
} from "../src/lib/validation";

const base = process.env.TEST_BASE_URL ?? "http://localhost:3000";

async function cookie(id: string) {
  const jwt = await new SignJWT({ sub: id, ver: 0 })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("10m")
    .sign(new TextEncoder().encode(process.env.SESSION_SECRET!));
  return `cibom_session=${jwt}`;
}

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {},
) {
  const response = await fetch(`${base}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.cookie ? { Cookie: options.cookie } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, body };
}

// ── Schema unit tests ───────────────────────────────────────────────────────

test("skema alokasi & buka shift memvalidasi dua pintu dan fallback", () => {
  const productId = randomUUID();
  const branchId = randomUUID();
  const staffId = randomUUID();
  const allocationId = randomUUID();

  assert.equal(
    stockAllocationCreateSchema.safeParse({
      branchId,
      staffId,
      items: [{ productId, allocatedQty: 10 }],
    }).success,
    true,
  );
  assert.equal(
    stockAllocationCreateSchema.safeParse({
      branchId,
      items: [{ productId, allocatedQty: 10 }],
    }).success,
    true,
    "Pintu 2 boleh hanya cabang",
  );
  assert.equal(
    stockAllocationCreateSchema.safeParse({
      staffId,
      items: [{ productId, allocatedQty: 10 }],
    }).success,
    true,
    "Pintu 2 boleh hanya staff",
  );
  assert.equal(
    stockAllocationCreateSchema.safeParse({
      items: [{ productId, allocatedQty: 10 }],
    }).success,
    false,
    "harus ada cabang atau staff",
  );
  assert.equal(
    stockAllocationCreateSchema.safeParse({
      branchId,
      items: [{ productId, allocatedQty: 0 }],
    }).success,
    false,
    "qty alokasi minimal 1",
  );

  assert.equal(
    stockAllocationOverrideSchema.safeParse({}).success,
    false,
    "override tanpa field ditolak",
  );
  assert.equal(
    stockAllocationOverrideSchema.safeParse({ staffId: null }).success,
    true,
  );
  assert.equal(
    stockAllocationCancelSchema.safeParse({ reason: "pendek" }).success,
    false,
  );
  assert.equal(
    stockAllocationResolveSchema.safeParse({ decision: "APPROVE_STAFF" })
      .success,
    true,
  );
  assert.equal(
    stockAllocationResolveSchema.safeParse({ decision: "LAINNYA" }).success,
    false,
  );

  // Buka shift manual tanpa paket maupun serah terima sudah dihapus.
  assert.equal(
    openShiftSchema.safeParse({
      branchId,
      openingCash: 0,
      items: [{ productId, openingStock: 5 }],
    }).success,
    false,
  );
  assert.equal(
    openShiftSchema.safeParse({ handoverId: allocationId }).success,
    true,
  );
  assert.equal(
    openShiftSchema.safeParse({ handoverId: allocationId, allocationId })
      .success,
    false,
    "hanya satu asal barang",
  );
  assert.equal(
    openShiftSchema.safeParse({
      allocationId,
      openingCash: 0,
      discrepancies: [{ productId, reportedQty: 8 }],
    }).success,
    true,
    "mode alokasi tidak wajib mengirim cabang/item",
  );
  assert.equal(
    openShiftSchema.safeParse({ openingCash: 0 }).success,
    false,
    "wajib memakai paket atau serah terima",
  );
});

test("skema koreksi alokasi (stockAllocationCorrectSchema) memvalidasi alasan dan jumlah", () => {
  const productA = randomUUID();
  const productB = randomUUID();

  assert.equal(
    stockAllocationCorrectSchema.safeParse({
      reason: "Koreksi stok pagi setelah hitung ulang",
      items: [
        { productId: productA, qty: 0 },
        { productId: productB, qty: 12 },
      ],
    }).success,
    true,
    "menerima alasan >= 10 karakter serta qty = 0 dan qty > 0",
  );

  assert.equal(
    stockAllocationCorrectSchema.safeParse({
      reason: "pendek",
      items: [{ productId: productA, qty: 5 }],
    }).success,
    false,
    "menolak alasan kurang dari 10 karakter",
  );

  assert.equal(
    stockAllocationCorrectSchema.safeParse({
      reason: "Koreksi stok negatif tidak boleh",
      items: [{ productId: productA, qty: -1 }],
    }).success,
    false,
    "menolak qty negatif",
  );

  assert.equal(
    stockAllocationCorrectSchema.safeParse({
      reason: "Koreksi stok pecahan tidak boleh",
      items: [{ productId: productA, qty: 2.5 }],
    }).success,
    false,
    "menolak qty non-integer",
  );

  assert.equal(
    stockAllocationCorrectSchema.safeParse({
      reason: "Koreksi tanpa item tidak boleh",
      items: [],
    }).success,
    false,
    "menolak array items kosong",
  );
});

// ── Integration fixtures ────────────────────────────────────────────────────

type Fixture = {
  users: string[];
  branches: string[];
  products: string[];
  batches: string[];
};

function newFixture(): Fixture {
  return { users: [], branches: [], products: [], batches: [] };
}

async function cleanup(pool: Pool, fixture: Fixture) {
  await clearHandovers(pool, fixture.branches);
  if (fixture.users.length > 0) {
    await pool.query(
      `DELETE FROM stock_allocations
        WHERE branch_id = ANY($1::uuid[])
           OR staff_id = ANY($2::uuid[])
           OR created_by_id = ANY($2::uuid[])`,
      [fixture.branches, fixture.users],
    );
    await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [
      fixture.users,
    ]);
    await pool.query(
      "DELETE FROM shifts WHERE staff_id = ANY($1::uuid[]) OR branch_id = ANY($2::uuid[])",
      [fixture.users, fixture.branches],
    );
  }
  if (fixture.batches.length > 0 || fixture.products.length > 0) {
    await pool.query(
      `DELETE FROM production_batches
        WHERE id = ANY($1::uuid[])
           OR product_id = ANY($2::uuid[])`,
      [fixture.batches, fixture.products],
    );
  }
  if (fixture.products.length > 0) {
    await pool.query("DELETE FROM products WHERE id = ANY($1::uuid[])", [
      fixture.products,
    ]);
  }
  if (fixture.branches.length > 0) {
    await pool.query("DELETE FROM branches WHERE id = ANY($1::uuid[])", [
      fixture.branches,
    ]);
  }
  if (fixture.users.length > 0) {
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      fixture.users,
    ]);
  }
}

async function makeUser(
  pool: Pool,
  fixture: Fixture,
  role: "ADMIN" | "STAFF_PENJUALAN",
  label: string,
) {
  const id = randomUUID();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  const username = `${label}${suffix}`;
  await pool.query(
    `INSERT INTO users (id, name, username, password_hash, role)
     VALUES ($1::uuid, $2, $3, 'unused', $4)`,
    [id, `${label} QA ${suffix.slice(0, 4)}`, username, role],
  );
  fixture.users.push(id);
  return { id, username };
}

async function makeBranch(pool: Pool, fixture: Fixture, label: string) {
  const id = randomUUID();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  await pool.query("INSERT INTO branches (id, name) VALUES ($1::uuid, $2)", [
    id,
    `${label} QA ${suffix}`,
  ]);
  fixture.branches.push(id);
  return id;
}

async function makeProduct(
  pool: Pool,
  fixture: Fixture,
  label: string,
  sellPrice = 5_000,
  hpp = 2_000,
) {
  const id = randomUUID();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10);
  await pool.query(
    `INSERT INTO products (id, name, category, sell_price, hpp)
     VALUES ($1::uuid, $2, 'Snack', $3, $4)`,
    [id, `${label} QA ${suffix}`, sellPrice, hpp],
  );
  fixture.products.push(id);
  return id;
}

async function makeProductionBatch(
  pool: Pool,
  fixture: Fixture,
  productId: string,
  qtyProduced: number,
  createdById: string,
) {
  const id = randomUUID();
  const suffix = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
  await pool.query(
    `INSERT INTO production_batches
       (id, batch_code, product_id, qty_produced, qty_remaining, status, created_by_id)
     VALUES ($1::uuid, $2, $3::uuid, $4, $4, 'ACTIVE', $5::uuid)`,
    [id, `PRD-QA-${suffix}`, productId, qtyProduced, createdById],
  );
  fixture.batches.push(id);
  return id;
}

// ── Pintu 1 + selisih terima ────────────────────────────────────────────────

test("Pintu 1: stok tetap angka admin, lapor selisih, guard soldQty, approve jadi 48", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "allocadmin");
    const staff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "allocstaff",
    );
    const branchId = await makeBranch(pool, fixture, "Alokasi Pintu 1");
    const productId = await makeProduct(pool, fixture, "Produk Pintu 1");
    const adminCookie = await cookie(admin.id);
    const staffCookie = await cookie(staff.id);

    const created = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        branchId,
        staffId: staff.id,
        items: [{ productId, allocatedQty: 50 }],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const allocationId = created.body.allocation.id as string;
    assert.equal(created.body.allocation.status, "PENDING");
    assert.equal(created.body.allocation.items[0].unitPrice, 5_000);
    assert.equal(created.body.allocation.items[0].unitHpp, 2_000);

    const available = await request("/api/allocations/available", {
      cookie: staffCookie,
    });
    assert.equal(available.status, 200);
    const availableAllocation = available.body.allocations.find(
      (row: { id: string }) => row.id === allocationId,
    );
    assert.ok(availableAllocation, "alokasi tampil untuk staff");
    assert.equal(
      "unitHpp" in availableAllocation.items[0],
      false,
      "HPP tidak boleh bocor ke respons staff",
    );

    const opened = await request("/api/shifts", {
      method: "POST",
      cookie: staffCookie,
      body: {
        allocationId,
        branchId,
        openingCash: 0,
        discrepancies: [
          { productId, reportedQty: 48, note: "2 pcs rusak saat angkut" },
        ],
      },
    });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const shiftId = opened.body.shiftId as string;

    const { rows: [allocation] } = await pool.query(
      `SELECT status, shift_id, staff_id, branch_id, discrepancy_note
         FROM stock_allocations WHERE id = $1`,
      [allocationId],
    );
    assert.equal(allocation.status, "DISCREPANCY");
    assert.equal(allocation.shift_id, shiftId);
    assert.equal(allocation.staff_id, staff.id);
    assert.equal(allocation.branch_id, branchId);
    assert.match(allocation.discrepancy_note, /rusak/);

    const { rows: [reportedItem] } = await pool.query(
      `SELECT allocated_qty, reported_qty, approved_qty
         FROM stock_allocation_items WHERE allocation_id = $1`,
      [allocationId],
    );
    assert.equal(reportedItem.allocated_qty, 50);
    assert.equal(reportedItem.reported_qty, 48);
    assert.equal(reportedItem.approved_qty, null);

    const { rows: [shift] } = await pool.query(
      "SELECT is_fallback_allocation, status FROM shifts WHERE id = $1",
      [shiftId],
    );
    assert.equal(shift.is_fallback_allocation, false);
    assert.equal(shift.status, "OPEN");

    const { rows: [stock] } = await pool.query(
      `SELECT opening_stock, restocked_qty, sold_qty
         FROM shift_stock WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productId],
    );
    assert.equal(stock.opening_stock, 50, "stok aktif tetap angka admin");

    // Sudah terjual 50/49 → penurunan ke 48 harus ditolak 409.
    await pool.query(
      "UPDATE shift_stock SET sold_qty = 50 WHERE shift_id = $1 AND product_id = $2",
      [shiftId, productId],
    );
    const reject50 = await request(
      `/api/admin/allocations/${allocationId}/resolve`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE_STAFF" },
      },
    );
    assert.equal(reject50.status, 409, JSON.stringify(reject50.body));
    assert.match(String(reject50.body.error), /sudah terjual 50/);

    await pool.query(
      "UPDATE shift_stock SET sold_qty = 49 WHERE shift_id = $1 AND product_id = $2",
      [shiftId, productId],
    );
    const reject49 = await request(
      `/api/admin/allocations/${allocationId}/resolve`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE_STAFF" },
      },
    );
    assert.equal(reject49.status, 409, JSON.stringify(reject49.body));

    const { rows: [stillAdmin] } = await pool.query(
      `SELECT status FROM stock_allocations WHERE id = $1`,
      [allocationId],
    );
    assert.equal(stillAdmin.status, "DISCREPANCY");

    await pool.query(
      "UPDATE shift_stock SET sold_qty = 48 WHERE shift_id = $1 AND product_id = $2",
      [shiftId, productId],
    );
    const resolved = await request(
      `/api/admin/allocations/${allocationId}/resolve`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE_STAFF", note: "Setuju angka fisik staff" },
      },
    );
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    assert.equal(resolved.body.allocation.status, "RESOLVED");

    const { rows: [approved] } = await pool.query(
      `SELECT opening_stock, restocked_qty, sold_qty
         FROM shift_stock WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productId],
    );
    assert.equal(approved.opening_stock, 48);
    assert.equal(approved.sold_qty, 48);

    const { rows: [resolvedAllocation] } = await pool.query(
      "SELECT status, resolve_note FROM stock_allocations WHERE id = $1",
      [allocationId],
    );
    assert.equal(resolvedAllocation.status, "RESOLVED");
    assert.equal(resolvedAllocation.resolve_note, "Setuju angka fisik staff");

    const { rows: [approvedItem] } = await pool.query(
      "SELECT approved_qty FROM stock_allocation_items WHERE allocation_id = $1",
      [allocationId],
    );
    assert.equal(approvedItem.approved_qty, 48);

    const { rows: audits } = await pool.query(
      `SELECT action, before, after FROM audit_logs
        WHERE entity_id = $1 ORDER BY created_at`,
      [allocationId],
    );
    assert.ok(audits.some((row) => row.action === "ALLOCATION_CREATE"));
    const resolveAudit = audits.find(
      (row) => row.action === "ALLOCATION_RESOLVE",
    );
    assert.ok(resolveAudit);
    assert.equal(resolveAudit.before.items[0].soldQty, 48);
    assert.equal(resolveAudit.after.items[0].approvedQty, 48);
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});

// ── Pintu 2, override, cancel ───────────────────────────────────────────────

test("Pintu 2: override PENDING, buka shift isi bagian kosong, cancel + audit", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "p2admin");
    const staffA = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "p2staffa",
    );
    const staffB = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "p2staffb",
    );
    const branchId = await makeBranch(pool, fixture, "Alokasi Pintu 2");
    // Cabang yang shift-nya berjalan tidak bisa dibuka lagi.
    const secondBranchId = await makeBranch(pool, fixture, "Alokasi Kedua");
    const productA = await makeProduct(pool, fixture, "Produk P2 A");
    const productB = await makeProduct(pool, fixture, "Produk P2 B");
    const adminCookie = await cookie(admin.id);

    // Pintu 2: admin hanya menentukan cabang; staff dilengkapi saat override.
    const created = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: { branchId, items: [{ productId: productA, allocatedQty: 10 }] },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const allocationId = created.body.allocation.id as string;
    assert.equal(created.body.allocation.staffId, null);

    const list = await request("/api/admin/allocations?status=PENDING", {
      cookie: adminCookie,
    });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const listed = list.body.allocations.find(
      (row: { id: string }) => row.id === allocationId,
    );
    assert.ok(listed, "alokasi muncul di daftar admin");
    assert.equal(listed.itemCount, 1);
    assert.equal(listed.totalAllocatedQty, 10);
    assert.equal(listed.branchName.includes("Alokasi Pintu 2"), true);

    const detail = await request(`/api/admin/allocations/${allocationId}`, {
      cookie: adminCookie,
    });
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.allocation.items[0].unitHpp, 2_000);

    const overridden = await request(
      `/api/admin/allocations/${allocationId}`,
      {
        method: "PATCH",
        cookie: adminCookie,
        body: {
          staffId: staffA.id,
          note: "Revisi qty pagi",
          items: [
            { productId: productA, allocatedQty: 12 },
            { productId: productB, allocatedQty: 5 },
          ],
        },
      },
    );
    assert.equal(overridden.status, 200, JSON.stringify(overridden.body));
    assert.equal(overridden.body.allocation.staffId, staffA.id);
    assert.equal(overridden.body.allocation.itemCount, 2);

    const { rows: allocationAfterOverride } = await pool.query(
      `SELECT staff_id, status FROM stock_allocations WHERE id = $1`,
      [allocationId],
    );
    assert.equal(allocationAfterOverride[0].staff_id, staffA.id);
    assert.equal(allocationAfterOverride[0].status, "PENDING");

    const { rows: itemsAfterOverride } = await pool.query(
      `SELECT product_id, allocated_qty FROM stock_allocation_items
        WHERE allocation_id = $1 ORDER BY allocated_qty`,
      [allocationId],
    );
    assert.deepEqual(
      itemsAfterOverride.map((row) => row.allocated_qty),
      [5, 12],
    );

    const { rows: overrideAudits } = await pool.query(
      "SELECT action, before, after FROM audit_logs WHERE entity_id = $1",
      [allocationId],
    );
    const overrideAudit = overrideAudits.find(
      (row) => row.action === "ALLOCATION_OVERRIDE",
    );
    assert.ok(overrideAudit);
    assert.equal(overrideAudit.before.items.length, 1);
    assert.equal(overrideAudit.after.items.length, 2);

    const opened = await request("/api/shifts", {
      method: "POST",
      cookie: await cookie(staffA.id),
      body: { allocationId, branchId, openingCash: 0 },
    });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const shiftId = opened.body.shiftId as string;

    const { rows: [received] } = await pool.query(
      "SELECT status, staff_id FROM stock_allocations WHERE id = $1",
      [allocationId],
    );
    assert.equal(received.status, "RECEIVED");
    assert.equal(received.staff_id, staffA.id);

    const { rows: receivedStock } = await pool.query(
      `SELECT product_id, opening_stock FROM shift_stock
        WHERE shift_id = $1 ORDER BY opening_stock`,
      [shiftId],
    );
    assert.deepEqual(
      receivedStock.map((row) => row.opening_stock),
      [5, 12],
    );

    const cancelAfterReceived = await request(
      `/api/admin/allocations/${allocationId}/cancel`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { reason: "Alokasi sudah dipakai membuka shift" },
      },
    );
    assert.equal(cancelAfterReceived.status, 409);

    // Pintu 2 kedua: admin hanya menentukan staff, cabang dilengkapi staff.
    const staffOnly = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        staffId: staffB.id,
        items: [{ productId: productA, allocatedQty: 7 }],
      },
    });
    assert.equal(staffOnly.status, 201, JSON.stringify(staffOnly.body));
    const staffOnlyId = staffOnly.body.allocation.id as string;
    assert.equal(staffOnly.body.allocation.branchId, null);

    const openedStaffOnly = await request("/api/shifts", {
      method: "POST",
      cookie: await cookie(staffB.id),
      body: { allocationId: staffOnlyId, branchId: secondBranchId, openingCash: 0 },
    });
    assert.equal(
      openedStaffOnly.status,
      201,
      JSON.stringify(openedStaffOnly.body),
    );

    const { rows: [filledBranch] } = await pool.query(
      "SELECT branch_id, status FROM stock_allocations WHERE id = $1",
      [staffOnlyId],
    );
    assert.equal(filledBranch.branch_id, secondBranchId, "cabang dilengkapi Pintu 2");
    assert.equal(filledBranch.status, "RECEIVED");

    // Cancel hanya boleh saat PENDING.
    const cancelTarget = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: { branchId, items: [{ productId: productB, allocatedQty: 3 }] },
    });
    assert.equal(cancelTarget.status, 201);
    const cancelId = cancelTarget.body.allocation.id as string;
    const cancelReason = "Salah input alokasi harian";

    const cancelled = await request(
      `/api/admin/allocations/${cancelId}/cancel`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { reason: cancelReason },
      },
    );
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.allocation.status, "CANCELLED");

    const { rows: [cancelledRow] } = await pool.query(
      "SELECT status, resolve_note FROM stock_allocations WHERE id = $1",
      [cancelId],
    );
    assert.equal(cancelledRow.status, "CANCELLED");
    assert.equal(cancelledRow.resolve_note, cancelReason);

    const cancelAudit = await pool.query(
      "SELECT action, reason FROM audit_logs WHERE entity_id = $1",
      [cancelId],
    );
    assert.ok(cancelAudit.rows.some((row) => row.action === "ALLOCATION_CANCEL"));

    const cancelTwice = await request(
      `/api/admin/allocations/${cancelId}/cancel`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { reason: cancelReason },
      },
    );
    assert.equal(cancelTwice.status, 409);
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});

// ── KEEP_ADMIN + fallback manual ────────────────────────────────────────────

test("KEEP_ADMIN mempertahankan angka admin dan fallback manual ditandai anomali", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "kaadmin");
    const staff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "kastaff",
    );
    const fallbackStaff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "kafallback",
    );
    const branchId = await makeBranch(pool, fixture, "Alokasi Keep Admin");
    // Cabang yang shift-nya berjalan tidak bisa dibuka lagi.
    const fallbackBranchId = await makeBranch(pool, fixture, "Alokasi Manual");
    const productId = await makeProduct(pool, fixture, "Produk Keep Admin");
    const adminCookie = await cookie(admin.id);

    const created = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        branchId,
        staffId: staff.id,
        items: [{ productId, allocatedQty: 20 }],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const allocationId = created.body.allocation.id as string;

    const opened = await request("/api/shifts", {
      method: "POST",
      cookie: await cookie(staff.id),
      body: {
        allocationId,
        branchId,
        openingCash: 0,
        discrepancies: [{ productId, reportedQty: 15, note: "Kurang 5" }],
      },
    });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const shiftId = opened.body.shiftId as string;

    const kept = await request(
      `/api/admin/allocations/${allocationId}/resolve`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "KEEP_ADMIN", note: "Hitung ulang admin: tetap 20" },
      },
    );
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.equal(kept.body.allocation.status, "RESOLVED");

    const { rows: [stock] } = await pool.query(
      `SELECT opening_stock, sold_qty FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productId],
    );
    assert.equal(stock.opening_stock, 20);

    const { rows: [keptItem] } = await pool.query(
      "SELECT approved_qty FROM stock_allocation_items WHERE allocation_id = $1",
      [allocationId],
    );
    assert.equal(keptItem.approved_qty, 20);

    // Layar lama yang masih mengirim buka shift manual ditolak.
    const fallback = await request("/api/shifts", {
      method: "POST",
      cookie: await cookie(fallbackStaff.id),
      body: {
        branchId: fallbackBranchId,
        openingCash: 75_000,
        items: [{ productId, openingStock: 6 }],
      },
    });
    assert.equal(fallback.status, 400);

    const opened2 = await request("/api/shifts", {
      method: "POST",
      cookie: await cookie(fallbackStaff.id),
      body: {
        openingCash: 75_000,
        handoverId: await seedHandover(pool, {
          staffId: fallbackStaff.id,
          branchId: fallbackBranchId,
          items: [{ productId, qty: 6 }],
        }),
      },
    });
    assert.equal(opened2.status, 201, JSON.stringify(opened2.body));
    const { rows: [handoverShift] } = await pool.query(
      "SELECT is_fallback_allocation, opening_cash FROM shifts WHERE id = $1",
      [opened2.body.shiftId],
    );
    assert.equal(handoverShift.is_fallback_allocation, false);
    assert.equal(handoverShift.opening_cash, 0, "modal kas dari layar lama diabaikan");
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});

// ── Koreksi alokasi (POST /api/admin/allocations/[id]/correct) ───────────────

test("Koreksi alokasi: tolak PENDING, sinkron batch/shift_stock/item, guard sold_qty, dan izinkan pada shift CLOSED VERIFIED", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "corradmin");
    const staff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "corrstaff",
    );
    const branchId = await makeBranch(pool, fixture, "Alokasi Koreksi");
    const productWithBatch = await makeProduct(
      pool,
      fixture,
      "Produk Batch Koreksi",
    );
    const productWithoutBatch = await makeProduct(
      pool,
      fixture,
      "Produk Tanpa Batch",
    );
    const productUnsold = await makeProduct(pool, fixture, "Produk Nol Koreksi");
    const productNew = await makeProduct(pool, fixture, "Produk Tambah Koreksi");

    const batchId = await makeProductionBatch(
      pool,
      fixture,
      productWithBatch,
      30,
      admin.id,
    );

    const adminCookie = await cookie(admin.id);
    const staffCookie = await cookie(staff.id);

    // 1. Alokasi PENDING tidak boleh dikoreksi (409).
    const created = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        branchId,
        staffId: staff.id,
        items: [
          { productId: productWithBatch, allocatedQty: 20 },
          { productId: productWithoutBatch, allocatedQty: 10 },
          { productId: productUnsold, allocatedQty: 5 },
        ],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const allocationId = created.body.allocation.id as string;

    const rejectPending = await request(
      `/api/admin/allocations/${allocationId}/correct`,
      {
        method: "POST",
        cookie: adminCookie,
        body: {
          reason: "Mencoba koreksi sebelum diterima staff",
          items: [
            { productId: productWithBatch, qty: 18 },
            { productId: productWithoutBatch, qty: 10 },
            { productId: productUnsold, qty: 5 },
          ],
        },
      },
    );
    assert.equal(rejectPending.status, 409, JSON.stringify(rejectPending.body));

    // Verifikasi batch sudah terpotong saat alokasi dibuat (30 - 20 = 10)
    // dan produk tanpa batch tidak memiliki production_batch_id.
    const { rows: [batchAfterAlloc] } = await pool.query(
      "SELECT qty_remaining FROM production_batches WHERE id = $1",
      [batchId],
    );
    assert.equal(batchAfterAlloc.qty_remaining, 10);

    const { rows: [noBatchAllocItem] } = await pool.query(
      `SELECT production_batch_id FROM stock_allocation_items
        WHERE allocation_id = $1 AND product_id = $2`,
      [allocationId, productWithoutBatch],
    );
    assert.equal(noBatchAllocItem.production_batch_id, null);

    // 2. Staff membuka shift sehingga alokasi menjadi RECEIVED pada shift OPEN.
    const opened = await request("/api/shifts", {
      method: "POST",
      cookie: staffCookie,
      body: { allocationId, branchId, openingCash: 0 },
    });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const shiftId = opened.body.shiftId as string;

    // 3. Guard sold_qty: koreksi di bawah jumlah terjual harus ditolak 409.
    await pool.query(
      "UPDATE shift_stock SET sold_qty = 8 WHERE shift_id = $1 AND product_id = $2",
      [shiftId, productWithoutBatch],
    );
    const rejectBelowSold = await request(
      `/api/admin/allocations/${allocationId}/correct`,
      {
        method: "POST",
        cookie: adminCookie,
        body: {
          reason: "Koreksi di bawah jumlah terjual seharusnya ditolak",
          items: [
            { productId: productWithBatch, qty: 20 },
            { productId: productWithoutBatch, qty: 7 },
            { productId: productUnsold, qty: 5 },
          ],
        },
      },
    );
    assert.equal(
      rejectBelowSold.status,
      409,
      JSON.stringify(rejectBelowSold.body),
    );
    assert.match(String(rejectBelowSold.body.error), /sudah terjual 8/);

    // Reset sold_qty ke 5 (masih <= 7 yang akan dikoreksi).
    await pool.query(
      "UPDATE shift_stock SET sold_qty = 5 WHERE shift_id = $1 AND product_id = $2",
      [shiftId, productWithoutBatch],
    );

    // 4. Koreksi pada shift OPEN:
    //    - productWithBatch: 20 -> 15 (pulihkan batch +5 jadi 15)
    //    - productWithoutBatch: 10 -> 7 (tanpa batch)
    //    - productUnsold: 5 -> 0 (approved_qty = 0, baris shift_stock dihapus)
    //    - productNew: tambah 6 (masuk stock_allocation_items & shift_stock)
    const openReason = "Koreksi alokasi pagi setelah cek fisik ulang";
    const correctedOpen = await request(
      `/api/admin/allocations/${allocationId}/correct`,
      {
        method: "POST",
        cookie: adminCookie,
        body: {
          reason: openReason,
          items: [
            { productId: productWithBatch, qty: 15 },
            { productId: productWithoutBatch, qty: 7 },
            { productId: productUnsold, qty: 0 },
            { productId: productNew, qty: 6 },
          ],
        },
      },
    );
    assert.equal(correctedOpen.status, 200, JSON.stringify(correctedOpen.body));

    // 4a. Item dengan production_batch_id memulihkan qty_remaining, shift_stock, dan approved_qty.
    const { rows: [batchAfterCorrect] } = await pool.query(
      "SELECT qty_remaining FROM production_batches WHERE id = $1",
      [batchId],
    );
    assert.equal(batchAfterCorrect.qty_remaining, 15);

    const { rows: [stockWithBatch] } = await pool.query(
      `SELECT opening_stock FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productWithBatch],
    );
    assert.equal(stockWithBatch.opening_stock, 15);

    const { rows: [itemWithBatch] } = await pool.query(
      `SELECT approved_qty FROM stock_allocation_items
        WHERE allocation_id = $1 AND product_id = $2`,
      [allocationId, productWithBatch],
    );
    assert.equal(itemWithBatch.approved_qty, 15);

    // 4b. Item tanpa production_batch_id memperbarui shift_stock & approved_qty tanpa menyentuh production_batches.
    const { rows: [stockWithoutBatch] } = await pool.query(
      `SELECT opening_stock FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productWithoutBatch],
    );
    assert.equal(stockWithoutBatch.opening_stock, 7);

    const { rows: [itemWithoutBatch] } = await pool.query(
      `SELECT approved_qty, production_batch_id FROM stock_allocation_items
        WHERE allocation_id = $1 AND product_id = $2`,
      [allocationId, productWithoutBatch],
    );
    assert.equal(itemWithoutBatch.approved_qty, 7);
    assert.equal(itemWithoutBatch.production_batch_id, null);

    const { rows: [noBatchCount] } = await pool.query(
      "SELECT count(*)::int AS cnt FROM production_batches WHERE product_id = $1",
      [productWithoutBatch],
    );
    assert.equal(noBatchCount.cnt, 0);

    // 4c. Produk baru ditambahkan ke stock_allocation_items dan shift_stock.
    const { rows: [newAllocItem] } = await pool.query(
      `SELECT allocated_qty, approved_qty FROM stock_allocation_items
        WHERE allocation_id = $1 AND product_id = $2`,
      [allocationId, productNew],
    );
    assert.equal(newAllocItem.allocated_qty, 6);
    assert.equal(newAllocItem.approved_qty, 6);

    const { rows: [newShiftStock] } = await pool.query(
      `SELECT opening_stock FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productNew],
    );
    assert.equal(newShiftStock.opening_stock, 6);

    // 4d. Item belum terjual diset qty = 0 -> approved_qty = 0 dan baris shift_stock dihapus.
    const { rows: [zeroAllocItem] } = await pool.query(
      `SELECT approved_qty FROM stock_allocation_items
        WHERE allocation_id = $1 AND product_id = $2`,
      [allocationId, productUnsold],
    );
    assert.equal(zeroAllocItem.approved_qty, 0);

    const { rows: zeroShiftStock } = await pool.query(
      `SELECT id FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productUnsold],
    );
    assert.equal(zeroShiftStock.length, 0);

    // 5. Pada shift CLOSED dengan settlement_status = 'VERIFIED', koreksi tetap berhasil (200)
    //    serta memperbarui shift_stock dan mencatat audit log ALLOCATION_CORRECT.
    await pool.query(
      `UPDATE shifts
          SET status = 'CLOSED',
              closed_at = NOW(),
              settlement_status = 'VERIFIED',
              settled_at = NOW(),
              actual_settlement = 0
        WHERE id = $1`,
      [shiftId],
    );

    const closedReason = "Koreksi pasca tutup shift sudah terverifikasi";
    const correctedClosed = await request(
      `/api/admin/allocations/${allocationId}/correct`,
      {
        method: "POST",
        cookie: adminCookie,
        body: {
          reason: closedReason,
          items: [
            { productId: productWithBatch, qty: 14 },
            { productId: productWithoutBatch, qty: 7 },
            { productId: productUnsold, qty: 0 },
            { productId: productNew, qty: 8 },
          ],
        },
      },
    );
    assert.equal(
      correctedClosed.status,
      200,
      JSON.stringify(correctedClosed.body),
    );

    const { rows: [closedStockWithBatch] } = await pool.query(
      `SELECT opening_stock FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productWithBatch],
    );
    assert.equal(closedStockWithBatch.opening_stock, 14);

    const { rows: [closedStockNew] } = await pool.query(
      `SELECT opening_stock FROM shift_stock
        WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productNew],
    );
    assert.equal(closedStockNew.opening_stock, 8);

    const { rows: correctAudits } = await pool.query(
      `SELECT action, reason, after FROM audit_logs
        WHERE entity_id = $1 AND action = 'ALLOCATION_CORRECT'
        ORDER BY created_at`,
      [allocationId],
    );
    assert.equal(correctAudits.length, 2);
    assert.equal(correctAudits[1].reason, closedReason);
    assert.equal(correctAudits[1].after.shiftStatus, "CLOSED");
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});
