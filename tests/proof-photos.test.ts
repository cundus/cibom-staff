// Integration test foto bukti QRIS & struk pengeluaran (H02).
// Butuh database lokal dan `pnpm dev`:
// node --env-file=.env --import tsx --test tests/proof-photos.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { SignJWT } from "jose";

const QRIS_PHOTO_KEY =
  "qris/2026-12/00000000-0000-4000-8000-000000000001.webp";
const EXPENSE_PHOTO_KEY =
  "expenses/2026-12/00000000-0000-4000-8000-000000000002.webp";
const OPTIONAL_EXPENSE_PHOTO_KEY =
  "expenses/2026-12/00000000-0000-4000-8000-000000000003.webp";

test("QRIS wajib foto, struk mengikuti kategori, dan toggle kategori tercatat", async () => {
  assert.equal(
    new URL(process.env.DATABASE_URL!).hostname,
    "localhost",
    "Use the local test database",
  );

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const staffId = randomUUID();
  const adminId = randomUUID();
  const branchId = randomUUID();
  const shiftId = randomUUID();
  const stockId = randomUUID();
  const requiredCategoryId = randomUUID();
  const optionalCategoryId = randomUUID();
  let auditCategoryId: string | null = null;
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
    options: {
      method?: "POST" | "PATCH";
      body?: unknown;
      cookie?: string;
    } = {},
  ) {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (options.cookie) headers.Cookie = options.cookie;
    const response = await fetch(`${base}${path}`, {
      method: options.method ?? "POST",
      headers,
      body:
        options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const payload = (await response.json().catch(() => ({}))) as Record<
      string,
      unknown
    >;
    return { response, payload };
  }

  try {
    await pool.query(
      "INSERT INTO users (id, name, username, password_hash, role) VALUES ($1::uuid, 'Proof QA Staff', $1::text, 'unused', 'STAFF_PENJUALAN'), ($2::uuid, 'Proof QA Admin', $2::text, 'unused', 'ADMIN')",
      [staffId, adminId],
    );
    await pool.query(
      "INSERT INTO branches (id, name) VALUES ($1::uuid, 'Proof QA Branch')",
      [branchId],
    );
    await pool.query(
      "INSERT INTO shifts (id, staff_id, branch_id, opening_cash) VALUES ($1,$2,$3,100000)",
      [shiftId, staffId, branchId],
    );
    await pool.query(
      `INSERT INTO shift_stock
        (id, shift_id, product_name, category, unit_price, opening_stock)
       VALUES ($1,$2,'Produk Bukti','Snack',5000,20)`,
      [stockId, shiftId],
    );
    await pool.query(
      `INSERT INTO expense_categories
        (id, name, is_active, max_amount, require_receipt_photo)
       VALUES ($1::uuid, $1::text, true, 500000, true),
              ($2::uuid, $2::text, true, 500000, false)`,
      [requiredCategoryId, optionalCategoryId],
    );

    const staff = await cookie(staffId);
    const admin = await cookie(adminId);
    const saleBody = {
      items: [{ shiftStockId: stockId, quantity: 1 }],
      paymentMethod: "QRIS",
      cashReceived: 5_000,
    };

    // 1. QRIS tanpa foto ditolak, foto dari folder salah juga ditolak.
    const missingQrisPhoto = await request(
      `/api/shifts/${shiftId}/transactions`,
      { cookie: staff, body: saleBody },
    );
    assert.equal(missingQrisPhoto.response.status, 400);
    assert.match(
      String(missingQrisPhoto.payload.error),
      /Foto bukti QRIS wajib diunggah/,
    );

    const wrongFolderPhoto = await request(
      `/api/shifts/${shiftId}/transactions`,
      {
        cookie: staff,
        body: { ...saleBody, qrisPhotoKey: EXPENSE_PHOTO_KEY },
      },
    );
    assert.equal(wrongFolderPhoto.response.status, 400);

    const qrisSale = await request(
      `/api/shifts/${shiftId}/transactions`,
      {
        cookie: staff,
        body: { ...saleBody, qrisPhotoKey: QRIS_PHOTO_KEY },
      },
    );
    assert.equal(qrisSale.response.status, 201);
    const qrisTransaction = qrisSale.payload.transaction as {
      id: string;
      qrisPhotoKey: string | null;
    };
    assert.equal(qrisTransaction.qrisPhotoKey, QRIS_PHOTO_KEY);
    const {
      rows: [savedQris],
    } = await pool.query(
      "SELECT qris_photo_key FROM transactions WHERE id = $1",
      [qrisTransaction.id],
    );
    assert.equal(savedQris.qris_photo_key, QRIS_PHOTO_KEY);

    // 2. CASH tetap berjalan tanpa foto dan menyimpan null.
    const cashSale = await request(
      `/api/shifts/${shiftId}/transactions`,
      {
        cookie: staff,
        body: {
          items: [{ shiftStockId: stockId, quantity: 1 }],
          paymentMethod: "CASH",
          cashReceived: 5_000,
        },
      },
    );
    assert.equal(cashSale.response.status, 201);
    const cashTransaction = cashSale.payload.transaction as {
      id: string;
      qrisPhotoKey: string | null;
    };
    assert.equal(cashTransaction.qrisPhotoKey, null);
    const {
      rows: [savedCash],
    } = await pool.query(
      "SELECT qris_photo_key FROM transactions WHERE id = $1",
      [cashTransaction.id],
    );
    assert.equal(savedCash.qris_photo_key, null);

    // 3. Kategori wajib struk menolak tanpa foto dan menerima foto valid.
    const expenseBase = {
      categoryId: requiredCategoryId,
      description: "Beli es batu",
      amount: 20_000,
    };
    const missingReceipt = await request(`/api/shifts/${shiftId}/expenses`, {
      cookie: staff,
      body: expenseBase,
    });
    assert.equal(missingReceipt.response.status, 400);
    assert.match(
      String(missingReceipt.payload.error),
      /Kategori ini mewajibkan foto struk/,
    );

    const wrongReceiptFolder = await request(
      `/api/shifts/${shiftId}/expenses`,
      {
        cookie: staff,
        body: { ...expenseBase, receiptPhotoKey: QRIS_PHOTO_KEY },
      },
    );
    assert.equal(wrongReceiptFolder.response.status, 400);

    const requiredExpense = await request(
      `/api/shifts/${shiftId}/expenses`,
      {
        cookie: staff,
        body: { ...expenseBase, receiptPhotoKey: EXPENSE_PHOTO_KEY },
      },
    );
    assert.equal(requiredExpense.response.status, 201);
    const requiredExpenseRow = requiredExpense.payload.expense as {
      id: string;
      receiptPhotoKey: string | null;
    };
    assert.equal(requiredExpenseRow.receiptPhotoKey, EXPENSE_PHOTO_KEY);
    const {
      rows: [savedReceipt],
    } = await pool.query(
      "SELECT receipt_photo_key FROM shift_expenses WHERE id = $1",
      [requiredExpenseRow.id],
    );
    assert.equal(savedReceipt.receipt_photo_key, EXPENSE_PHOTO_KEY);

    // 4. Kategori opsional boleh tanpa foto maupun dengan foto.
    for (const receiptPhotoKey of [undefined, OPTIONAL_EXPENSE_PHOTO_KEY]) {
      const optionalExpense = await request(
        `/api/shifts/${shiftId}/expenses`,
        {
          cookie: staff,
          body: {
            categoryId: optionalCategoryId,
            description: "Beli plastik",
            amount: 5_000,
            ...(receiptPhotoKey ? { receiptPhotoKey } : {}),
          },
        },
      );
      assert.equal(optionalExpense.response.status, 201);
      assert.equal(
        (optionalExpense.payload.expense as { receiptPhotoKey: string | null })
          .receiptPhotoKey,
        receiptPhotoKey ?? null,
      );
    }

    // 5. Toggle requireReceiptPhoto lewat API tercatat di audit_logs.
    const categoryName = `Foto QA ${randomUUID().slice(0, 8)}`;
    const created = await request("/api/admin/expense-categories", {
      method: "POST",
      cookie: admin,
      body: {
        name: categoryName,
        maxAmount: null,
        sortOrder: 0,
        requireReceiptPhoto: true,
      },
    });
    assert.equal(created.response.status, 201);
    const createdCategory = created.payload.category as {
      id: string;
      requireReceiptPhoto: boolean;
    };
    assert.equal(createdCategory.requireReceiptPhoto, true);
    auditCategoryId = createdCategory.id;

    const updated = await request(
      `/api/admin/expense-categories/${createdCategory.id}`,
      {
        method: "PATCH",
        cookie: admin,
        body: {
          name: categoryName,
          maxAmount: null,
          sortOrder: 0,
          isActive: true,
          requireReceiptPhoto: false,
        },
      },
    );
    assert.equal(updated.response.status, 200);
    assert.equal(
      (updated.payload.category as { requireReceiptPhoto: boolean })
        .requireReceiptPhoto,
      false,
    );

    const { rows: audits } = await pool.query<{
      action: string;
      before: Record<string, unknown>;
      after: Record<string, unknown>;
    }>(
      `SELECT action, before, after FROM audit_logs
       WHERE entity_type = 'EXPENSE_CATEGORY' AND entity_id = $1
       ORDER BY created_at`,
      [createdCategory.id],
    );
    assert.ok(audits.some((row) => row.action === "EXPENSE_CATEGORY_CREATE"));
    const toggleAudit = audits.find(
      (row) => row.action === "EXPENSE_CATEGORY_UPDATE",
    );
    assert.ok(toggleAudit, "toggle kategori harus tercatat di audit_logs");
    assert.equal(toggleAudit.before.requireReceiptPhoto, true);
    assert.equal(toggleAudit.after.requireReceiptPhoto, false);
  } finally {
    const categoryIds = [
      requiredCategoryId,
      optionalCategoryId,
      ...(auditCategoryId ? [auditCategoryId] : []),
    ];
    await pool.query("DELETE FROM shift_expenses WHERE shift_id = $1", [
      shiftId,
    ]);
    await pool.query("DELETE FROM transactions WHERE shift_id = $1", [
      shiftId,
    ]);
    await pool.query("DELETE FROM shift_stock WHERE shift_id = $1", [shiftId]);
    await pool.query("DELETE FROM shifts WHERE id = $1", [shiftId]);
    await pool.query(
      "DELETE FROM audit_logs WHERE entity_type = 'EXPENSE_CATEGORY' AND entity_id = ANY($1::text[])",
      [categoryIds],
    );
    await pool.query("DELETE FROM expense_categories WHERE id = ANY($1::uuid[])", [
      categoryIds,
    ]);
    await pool.query("DELETE FROM branches WHERE id = $1", [branchId]);
    await pool.query("DELETE FROM users WHERE id = ANY($1::uuid[])", [
      [staffId, adminId],
    ]);
    await pool.end();
  }
});
