// Butuh DATABASE_URL (dimuat dari .env) karena modul query menginisialisasi pool;
// test ADMIN otomatis skip bila PostgreSQL lokal tidak tersedia:
// node --env-file=.env --import tsx --test tests/nav-badges.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";
import { NAV_BADGE_HREFS, formatBadgeCount } from "../src/lib/nav-badges";

const NAV_BADGE_HREF_SET = new Set<string>(Object.values(NAV_BADGE_HREFS));

test("formatBadgeCount menyembunyikan 0 dan memadatkan di atas 99", () => {
  assert.equal(formatBadgeCount(0), null);
  assert.equal(formatBadgeCount(-4), null);
  assert.equal(formatBadgeCount(Number.NaN), null);
  assert.equal(formatBadgeCount(5), "5");
  assert.equal(formatBadgeCount(99), "99");
  assert.equal(formatBadgeCount(100), "99+");
  assert.equal(formatBadgeCount(1234), "99+");
});

test("getPendingNavBadges mengembalikan {} tanpa permission approvals:manage", async (t) => {
  // Modul query menginisialisasi pool saat diimpor, jadi butuh DATABASE_URL.
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }

  const { getPendingNavBadges } = await import("../src/queries/nav-badges");

  assert.deepEqual(await getPendingNavBadges("STAFF_PENJUALAN"), {});
  assert.deepEqual(await getPendingNavBadges("STAFF_PRODUKSI"), {});
  // Permission efektif kosong juga harus menutup akses walau role ADMIN.
  assert.deepEqual(await getPendingNavBadges("ADMIN", []), {});
});

test("getPendingNavBadges mengembalikan angka valid untuk ADMIN", async (t) => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }
  const hostname = new URL(databaseUrl).hostname;
  if (hostname !== "localhost" && hostname !== "127.0.0.1") {
    t.skip("Integration test hanya berjalan di database lokal");
    return;
  }

  const probe = new Pool({ connectionString: databaseUrl });
  let ready = false;
  try {
    await probe.query("select 1");
    const { rows } = await probe.query<{ table_name: string | null }>(
      `select to_regclass('public.shift_expenses')::text as table_name
       union all select to_regclass('public.transactions')::text
       union all select to_regclass('public.shifts')::text
       union all select to_regclass('public.master_requests')::text
       union all select to_regclass('public.stock_allocations')::text
       union all select to_regclass('public.restock_requests')::text`,
    );
    ready = rows.every((row) => row.table_name !== null);
  } catch {
    ready = false;
  } finally {
    await probe.end();
  }

  if (!ready) {
    t.skip("PostgreSQL lokal tidak aktif atau tabel H10 belum dimigrasi");
    return;
  }

  const { getPendingNavBadges } = await import("../src/queries/nav-badges");
  try {
    const badges = await getPendingNavBadges("ADMIN");

    assert.equal(typeof badges, "object");
    for (const [href, value] of Object.entries(badges)) {
      assert.ok(
        NAV_BADGE_HREF_SET.has(href),
        `href badge tidak dikenal: ${href}`,
      );
      assert.ok(Number.isInteger(value), `${href} harus bilangan bulat`);
      assert.ok(value > 0, `${href} hanya disertakan bila > 0`);
    }
  } finally {
    // Tutup pool global agar proses test tidak menggantung.
    const { pool } = await import("../src/db");
    await pool.end();
  }
});
