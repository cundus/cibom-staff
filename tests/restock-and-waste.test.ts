// Integration test H05 — membutuhkan DB lokal & `pnpm dev`:
// node --env-file=.env --import tsx --test tests/restock-and-waste.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { clearHandovers, seedHandover } from "./handover-fixture";
import { SignJWT } from "jose";
import {
  closeShiftSchema,
  restockConfirmSchema,
  restockRejectSchema,
  restockRequestCreateSchema,
  restockSendSchema,
} from "../src/lib/validation";
import { getShiftDetail } from "../src/queries/shifts";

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

async function page(path: string, cookie: string) {
  const response = await fetch(`${base}${path}`, { headers: { Cookie: cookie } });
  return { status: response.status, text: await response.text() };
}

// ── Schema unit tests ───────────────────────────────────────────────────────

test("skema restock & tutup shift memvalidasi qty dan waste", () => {
  const productId = randomUUID();
  const allocationId = randomUUID();

  assert.equal(
    restockRequestCreateSchema.safeParse({
      items: [{ productId, requestedQty: 3 }],
    }).success,
    true,
  );
  assert.equal(
    restockRequestCreateSchema.safeParse({
      items: [{ productId, requestedQty: 0 }],
    }).success,
    false,
    "request minimal 1",
  );
  assert.equal(
    restockSendSchema.safeParse({
      items: [{ productId, allocatedQty: 5 }],
      requestId: allocationId,
    }).success,
    true,
  );
  assert.equal(
    restockRejectSchema.safeParse({ reason: "pendek" }).success,
    false,
    "alasan penolakan minimal 10 karakter",
  );
  assert.equal(
    restockConfirmSchema.safeParse({
      discrepancies: [{ productId, reportedQty: 2 }],
    }).success,
    true,
  );

  // Payload tutup shift lama (tanpa wasteQty) tetap valid dan default 0.
  const legacyClose = closeShiftSchema.safeParse({
    closingCash: 100_000,
    stockCounts: [{ shiftStockId: randomUUID(), physicalStock: 3 }],
  });
  assert.equal(legacyClose.success, true);
  if (legacyClose.success) {
    assert.equal(legacyClose.data.stockCounts?.[0].wasteQty, 0);
  }
  assert.equal(
    closeShiftSchema.safeParse({
      closingCash: 100_000,
      stockCounts: [
        { shiftStockId: randomUUID(), physicalStock: 3, wasteQty: -1 },
      ],
    }).success,
    false,
    "waste tidak boleh negatif",
  );
});

// ── Integration fixtures ────────────────────────────────────────────────────

type Fixture = {
  users: string[];
  branches: string[];
  products: string[];
};

function newFixture(): Fixture {
  return { users: [], branches: [], products: [] };
}

async function cleanup(pool: Pool, fixture: Fixture) {
  const { rows: shiftRows } = await pool.query<{ id: string }>(
    "SELECT id FROM shifts WHERE staff_id = ANY($1::uuid[]) OR branch_id = ANY($2::uuid[])",
    [fixture.users, fixture.branches],
  );
  const shiftIds = shiftRows.map((row) => row.id);

  await pool.query(
    `DELETE FROM restock_requests
      WHERE shift_id = ANY($1::uuid[])
         OR requested_by_id = ANY($2::uuid[])
         OR handled_by_id = ANY($2::uuid[])`,
    [shiftIds, fixture.users],
  );
  if (shiftIds.length > 0) {
    await pool.query(
      `DELETE FROM transaction_items
        WHERE transaction_id IN (SELECT id FROM transactions WHERE shift_id = ANY($1::uuid[]))`,
      [shiftIds],
    );
    await pool.query(
      "DELETE FROM transactions WHERE shift_id = ANY($1::uuid[])",
      [shiftIds],
    );
    await pool.query(
      "DELETE FROM shift_expenses WHERE shift_id = ANY($1::uuid[])",
      [shiftIds],
    );
  }
  await clearHandovers(pool, fixture.branches);
  await pool.query(
    `DELETE FROM stock_allocations
      WHERE shift_id = ANY($1::uuid[])
         OR branch_id = ANY($2::uuid[])
         OR staff_id = ANY($3::uuid[])
         OR created_by_id = ANY($3::uuid[])`,
    [shiftIds, fixture.branches, fixture.users],
  );
  await pool.query("DELETE FROM audit_logs WHERE actor_id = ANY($1::uuid[])", [
    fixture.users,
  ]);
  if (shiftIds.length > 0) {
    await pool.query("DELETE FROM shifts WHERE id = ANY($1::uuid[])", [
      shiftIds,
    ]);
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
  await pool.query(
    `INSERT INTO users (id, name, username, password_hash, role)
     VALUES ($1::uuid, $2, $3, 'unused', $4)`,
    [id, `${label} QA ${suffix.slice(0, 4)}`, `${label}${suffix}`, role],
  );
  fixture.users.push(id);
  return { id };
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

// ── Alur lengkap: request → kirim → terima → jual → selisih → tutup ─────────

test("restock 2 arah, oversell guard, selisih terima, dan retur/waste tutup shift", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "restockadmin");
    const staff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "restockstaff",
    );
    const branchId = await makeBranch(pool, fixture, "Restock QA");
    const productA = await makeProduct(pool, fixture, "Produk Restock A");
    const productB = await makeProduct(pool, fixture, "Produk Restock B");
    const adminCookie = await cookie(admin.id);
    const staffCookie = await cookie(staff.id);

    // Buka shift dari alokasi awal: A=10, B belum ada di stok awal.
    const initial = await request("/api/admin/allocations", {
      method: "POST",
      cookie: adminCookie,
      body: {
        branchId,
        staffId: staff.id,
        items: [{ productId: productA, allocatedQty: 10 }],
      },
    });
    assert.equal(initial.status, 201, JSON.stringify(initial.body));

    const opened = await request("/api/shifts", {
      method: "POST",
      cookie: staffCookie,
      body: {
        allocationId: initial.body.allocation.id,
        branchId,
        openingCash: 0,
      },
    });
    assert.equal(opened.status, 201, JSON.stringify(opened.body));
    const shiftId = opened.body.shiftId as string;

    const [posPage, closePage, allocationPage] = await Promise.all([
      page("/shift/pos", staffCookie),
      page("/shift/close", staffCookie),
      page("/admin/alokasi-stok", adminCookie),
    ]);
    assert.equal(posPage.status, 200);
    assert.match(posPage.text, /Minta restock/);
    assert.equal(closePage.status, 200);
    assert.match(closePage.text, /Retur ke dapur/);
    assert.equal(allocationPage.status, 200);
    assert.match(allocationPage.text, /Kirim restock/);

    // Arah 1: staff request restock A=5 dan produk baru B=7.
    const requested = await request(
      `/api/shifts/${shiftId}/restock-requests`,
      {
        method: "POST",
        cookie: staffCookie,
        body: {
          items: [
            { productId: productA, requestedQty: 5 },
            { productId: productB, requestedQty: 7 },
          ],
          note: "Tambah stok siang",
        },
      },
    );
    assert.equal(requested.status, 201, JSON.stringify(requested.body));
    assert.equal(requested.body.restockRequest.status, "PENDING");
    assert.equal(requested.body.restockRequest.items.length, 2);
    const requestId = requested.body.restockRequest.id as string;

    const { rows: requestAudits } = await pool.query(
      "SELECT action FROM audit_logs WHERE entity_id = $1",
      [requestId],
    );
    assert.ok(
      requestAudits.some((row) => row.action === "RESTOCK_REQUEST_CREATE"),
    );

    // Arah 2: admin mengirim restock dari request (qty boleh diubah).
    const sent = await request(`/api/admin/shifts/${shiftId}/restock`, {
      method: "POST",
      cookie: adminCookie,
      body: {
        requestId,
        items: [
          { productId: productA, allocatedQty: 5 },
          { productId: productB, allocatedQty: 7 },
        ],
        note: "Kirim dari dapur",
      },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.equal(sent.body.allocation.type, "RESTOCK");
    assert.equal(sent.body.allocation.status, "PENDING");
    const restockId = sent.body.allocation.id as string;

    const { rows: [fulfilled] } = await pool.query(
      "SELECT status, allocation_id, handled_by_id FROM restock_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(fulfilled.status, "FULFILLED");
    assert.equal(fulfilled.allocation_id, restockId);
    assert.equal(fulfilled.handled_by_id, admin.id);

    const posWithRestock = await page("/shift/pos", staffCookie);
    assert.equal(posWithRestock.status, 200);
    assert.match(posWithRestock.text, /kiriman restock menunggu diterima/);

    // Staff menerima restock tanpa selisih.
    const received = await request(
      `/api/shifts/${shiftId}/restocks/${restockId}/confirm`,
      { method: "POST", cookie: staffCookie, body: {} },
    );
    assert.equal(received.status, 200, JSON.stringify(received.body));
    assert.equal(received.body.allocation.status, "RECEIVED");

    const { rows: stockAfterReceive } = await pool.query(
      `SELECT product_id, opening_stock, restocked_qty, sold_qty
         FROM shift_stock WHERE shift_id = $1 ORDER BY opening_stock`,
      [shiftId],
    );
    assert.deepEqual(
      stockAfterReceive.map((row) => ({
        id: row.product_id,
        opening: row.opening_stock,
        restocked: row.restocked_qty,
        sold: row.sold_qty,
      })),
      [
        { id: productB, opening: 0, restocked: 7, sold: 0 },
        { id: productA, opening: 10, restocked: 5, sold: 0 },
      ],
      "produk baru dibuat dengan opening 0 + restocked 7",
    );

    const { rows: stockIds } = await pool.query<{
      id: string;
      product_id: string;
    }>("SELECT id, product_id FROM shift_stock WHERE shift_id = $1", [shiftId]);
    const stockA = stockIds.find((row) => row.product_id === productA)!.id;
    const stockB = stockIds.find((row) => row.product_id === productB)!.id;

    // Jual A=14 (melebihi opening 10, masih dalam total 15) dan B=7.
    const saleA = await request(`/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      cookie: staffCookie,
      body: {
        items: [{ shiftStockId: stockA, quantity: 14 }],
        paymentMethod: "CASH",
        cashReceived: 70_000,
      },
    });
    assert.equal(saleA.status, 201, JSON.stringify(saleA.body));

    const saleB = await request(`/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      cookie: staffCookie,
      body: {
        items: [{ shiftStockId: stockB, quantity: 7 }],
        paymentMethod: "CASH",
        cashReceived: 35_000,
      },
    });
    assert.equal(saleB.status, 201, JSON.stringify(saleB.body));

    // Oversell guard: sisa A tinggal 1, minta 2 harus ditolak.
    const oversell = await request(`/api/shifts/${shiftId}/transactions`, {
      method: "POST",
      cookie: staffCookie,
      body: {
        items: [{ shiftStockId: stockA, quantity: 2 }],
        paymentMethod: "CASH",
        cashReceived: 10_000,
      },
    });
    assert.equal(oversell.status, 409, JSON.stringify(oversell.body));
    assert.match(String(oversell.body.error), /tinggal 1/);

    // Kirim restock kedua A=3, staff lapor fisik 2 (selisih 1).
    const sentAgain = await request(`/api/admin/shifts/${shiftId}/restock`, {
      method: "POST",
      cookie: adminCookie,
      body: { items: [{ productId: productA, allocatedQty: 3 }] },
    });
    assert.equal(sentAgain.status, 201, JSON.stringify(sentAgain.body));
    const restockId2 = sentAgain.body.allocation.id as string;

    const receivedDiscrepancy = await request(
      `/api/shifts/${shiftId}/restocks/${restockId2}/confirm`,
      {
        method: "POST",
        cookie: staffCookie,
        body: {
          discrepancies: [
            { productId: productA, reportedQty: 2, note: "1 rusak" },
          ],
        },
      },
    );
    assert.equal(
      receivedDiscrepancy.status,
      200,
      JSON.stringify(receivedDiscrepancy.body),
    );
    assert.equal(receivedDiscrepancy.body.allocation.status, "DISCREPANCY");

    const { rows: [afterDiscrepancy] } = await pool.query(
      `SELECT opening_stock, restocked_qty, sold_qty
         FROM shift_stock WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productA],
    );
    assert.equal(afterDiscrepancy.restocked_qty, 8, "angka admin tetap dipakai");
    assert.equal(afterDiscrepancy.sold_qty, 14);

    const { rows: [reportedItem] } = await pool.query(
      `SELECT allocated_qty, reported_qty FROM stock_allocation_items
        WHERE allocation_id = $1`,
      [restockId2],
    );
    assert.equal(reportedItem.reported_qty, 2);

    // Admin menyetujui angka staff → restocked A menjadi 5 + 2 = 7.
    const resolved = await request(
      `/api/admin/allocations/${restockId2}/resolve`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { decision: "APPROVE_STAFF", note: "Setuju angka fisik staff" },
      },
    );
    assert.equal(resolved.status, 200, JSON.stringify(resolved.body));

    const { rows: [afterResolve] } = await pool.query(
      `SELECT opening_stock, restocked_qty, sold_qty
         FROM shift_stock WHERE shift_id = $1 AND product_id = $2`,
      [shiftId, productA],
    );
    assert.equal(afterResolve.opening_stock, 10);
    assert.equal(afterResolve.restocked_qty, 7);
    assert.equal(afterResolve.sold_qty, 14);

    // Retur + waste melebihi sisa 3 ditolak selama belum dikonfirmasi.
    const excessive = await request(`/api/shifts/${shiftId}/close`, {
      method: "POST",
      cookie: staffCookie,
      body: {
        closingCash: 105_000,
        stockCounts: [
          { shiftStockId: stockA, physicalStock: 3, wasteQty: 1 },
          { shiftStockId: stockB, physicalStock: 0, wasteQty: 0 },
        ],
        notes: "1 pcs A rusak saat tutup shift",
      },
    });
    assert.equal(excessive.status, 400, JSON.stringify(excessive.body));
    assert.match(excessive.body.error, /lebih dari sisa 3 pcs/);

    // Tutup shift: A sisa sistem 3, retur 2 + waste 1 → selisih 0.
    const closed = await request(`/api/shifts/${shiftId}/close`, {
      method: "POST",
      cookie: staffCookie,
      body: {
        closingCash: 105_000,
        stockCounts: [
          { shiftStockId: stockA, physicalStock: 2, wasteQty: 1 },
          { shiftStockId: stockB, physicalStock: 0, wasteQty: 0 },
        ],
        notes: "1 pcs A rusak saat tutup shift",
      },
    });
    assert.equal(closed.status, 200, JSON.stringify(closed.body));

    const { rows: closedStock } = await pool.query(
      `SELECT product_id, physical_stock, waste_qty
         FROM shift_stock WHERE shift_id = $1 ORDER BY product_id`,
      [shiftId],
    );
    const byProduct = new Map(closedStock.map((row) => [row.product_id, row]));
    assert.equal(byProduct.get(productA)!.physical_stock, 2);
    assert.equal(byProduct.get(productA)!.waste_qty, 1);
    assert.equal(byProduct.get(productB)!.physical_stock, 0);
    assert.equal(byProduct.get(productB)!.waste_qty, 0);

    const detail = await getShiftDetail(shiftId);
    assert.ok(detail);
    const detailA = detail.stock.find(
      (row) => row.productName.includes("Produk Restock A"),
    );
    assert.ok(detailA);
    assert.equal(detailA.totalStock, 17);
    assert.equal(detailA.restockedQty, 7);
    assert.equal(detailA.remaining, 3);
    assert.equal(detailA.wasteQty, 1);
    assert.equal(
      detailA.stockDifference,
      0,
      "(retur 2 + waste 1) − sisa sistem 3",
    );
    const detailB = detail.stock.find(
      (row) => row.productName.includes("Produk Restock B"),
    );
    assert.ok(detailB);
    assert.equal(detailB.stockDifference, 0);
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});

// ── Penolakan request & isolasi antar staff ─────────────────────────────────

test("request restock bisa ditolak admin dan shift staff lain tidak bisa dipakai", async () => {
  assert.equal(new URL(process.env.DATABASE_URL!).hostname, "localhost");
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const fixture = newFixture();

  try {
    const admin = await makeUser(pool, fixture, "ADMIN", "rejectadmin");
    const staff = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "rejectstaff",
    );
    const other = await makeUser(
      pool,
      fixture,
      "STAFF_PENJUALAN",
      "rejectother",
    );
    const branchId = await makeBranch(pool, fixture, "Reject QA");
    const productId = await makeProduct(pool, fixture, "Produk Reject");
    const adminCookie = await cookie(admin.id);
    const staffCookie = await cookie(staff.id);
    const otherCookie = await cookie(other.id);

    const fallback = await request("/api/shifts", {
      method: "POST",
      cookie: staffCookie,
      body: {
        handoverId: await seedHandover(pool, {
          staffId: staff.id,
          branchId,
          items: [{ productId, qty: 5 }],
        }),
      },
    });
    assert.equal(fallback.status, 201, JSON.stringify(fallback.body));
    const shiftId = fallback.body.shiftId as string;

    const otherRequest = await request(
      `/api/shifts/${shiftId}/restock-requests`,
      {
        method: "POST",
        cookie: otherCookie,
        body: { items: [{ productId, requestedQty: 2 }] },
      },
    );
    assert.equal(
      otherRequest.status,
      409,
      "staff lain tidak boleh request ke shift ini",
    );

    const requested = await request(
      `/api/shifts/${shiftId}/restock-requests`,
      {
        method: "POST",
        cookie: staffCookie,
        body: { items: [{ productId, requestedQty: 2 }] },
      },
    );
    assert.equal(requested.status, 201, JSON.stringify(requested.body));
    const requestId = requested.body.restockRequest.id as string;

    const rejectedShort = await request(
      `/api/admin/restock-requests/${requestId}/reject`,
      { method: "POST", cookie: adminCookie, body: { reason: "pendek" } },
    );
    assert.equal(rejectedShort.status, 400);

    const rejected = await request(
      `/api/admin/restock-requests/${requestId}/reject`,
      {
        method: "POST",
        cookie: adminCookie,
        body: { reason: "Stok dapur sedang kosong" },
      },
    );
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body));
    assert.equal(rejected.body.restockRequest.status, "REJECTED");

    const { rows: [row] } = await pool.query(
      "SELECT status, handle_note, handled_by_id FROM restock_requests WHERE id = $1",
      [requestId],
    );
    assert.equal(row.status, "REJECTED");
    assert.equal(row.handle_note, "Stok dapur sedang kosong");
    assert.equal(row.handled_by_id, admin.id);

    const { rows: audits } = await pool.query(
      "SELECT action FROM audit_logs WHERE entity_id = $1",
      [requestId],
    );
    assert.ok(audits.some((entry) => entry.action === "RESTOCK_REQUEST_REJECT"));
  } finally {
    await cleanup(pool, fixture);
    await pool.end();
  }
});
