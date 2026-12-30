// Butuh DATABASE_URL (dimuat dari .env) karena modul query menginisialisasi pool;
// test ADMIN otomatis skip bila PostgreSQL lokal tidak tersedia:
// node --env-file=.env --import tsx --test tests/nav-badges.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { Pool } from "pg";
import {
  FOLLOW_UP_ACTIONS,
  NAV_BADGE_HREFS,
  buildFollowUpItems,
  formatBadgeCount,
  sumPendingBadges,
} from "../src/lib/nav-badges";
import {
  getCachedAuthUser,
  invalidateAuthUserCache,
  setCachedAuthUser,
  type CachedSessionUser,
} from "../src/lib/auth-cache";

const NAV_BADGE_HREF_SET = new Set<string>(Object.values(NAV_BADGE_HREFS));

function cachedUser(id: string): CachedSessionUser {
  const timestamp = new Date("2026-01-01T00:00:00.000Z");
  return {
    id,
    name: "Test User",
    username: `user-${id}`,
    email: null,
    phone: null,
    role: "ADMIN",
    isActive: true,
    mustChangePassword: false,
    sessionVersion: 0,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

test("auth cache menyimpan dan menginvalidasi data user sesi", () => {
  invalidateAuthUserCache();

  const first = cachedUser("user-1");
  const second = cachedUser("user-2");
  setCachedAuthUser(first);
  setCachedAuthUser(second);

  assert.equal(getCachedAuthUser("user-1"), first);
  assert.equal(getCachedAuthUser("user-2"), second);

  invalidateAuthUserCache("user-1");
  assert.equal(getCachedAuthUser("user-1"), undefined);
  assert.equal(getCachedAuthUser("user-2"), second);

  invalidateAuthUserCache();
  assert.equal(getCachedAuthUser("user-2"), undefined);
});

test("auth cache kedaluwarsa setelah TTL 30 detik", () => {
  invalidateAuthUserCache();
  const originalNow = Date.now;
  let now = originalNow();
  Date.now = () => now;

  try {
    setCachedAuthUser(cachedUser("ttl-user"));
    assert.ok(getCachedAuthUser("ttl-user"));

    now += 30_001;
    assert.equal(getCachedAuthUser("ttl-user"), undefined);
  } finally {
    Date.now = originalNow;
    invalidateAuthUserCache();
  }
});

test("auth cache membatasi 500 entri dan menghapus yang tertua", () => {
  invalidateAuthUserCache();

  for (let i = 0; i <= 500; i += 1) {
    setCachedAuthUser(cachedUser(`limit-${i}`));
  }

  assert.equal(getCachedAuthUser("limit-0"), undefined);
  assert.ok(getCachedAuthUser("limit-1"));
  assert.ok(getCachedAuthUser("limit-500"));
  invalidateAuthUserCache();
});

test("formatBadgeCount menyembunyikan 0 dan memadatkan di atas 99", () => {
  assert.equal(formatBadgeCount(0), null);
  assert.equal(formatBadgeCount(-4), null);
  assert.equal(formatBadgeCount(Number.NaN), null);
  assert.equal(formatBadgeCount(5), "5");
  assert.equal(formatBadgeCount(99), "99");
  assert.equal(formatBadgeCount(100), "99+");
  assert.equal(formatBadgeCount(1234), "99+");
});

test("sumPendingBadges menjumlahkan angka valid dan mengabaikan nilai tidak valid", () => {
  assert.equal(sumPendingBadges(undefined), 0);
  assert.equal(sumPendingBadges({}), 0);
  assert.equal(
    sumPendingBadges({
      [NAV_BADGE_HREFS.allocations]: 10,
      [NAV_BADGE_HREFS.expenses]: 2.9,
      [NAV_BADGE_HREFS.qris]: 0,
      [NAV_BADGE_HREFS.settlements]: -3,
      [NAV_BADGE_HREFS.staffRegistrations]: Number.NaN,
      [NAV_BADGE_HREFS.masterRequests]: Number.POSITIVE_INFINITY,
    }),
    12,
  );
});

test("buildFollowUpItems hanya menyertakan item count > 0 sesuai urutan dan label", () => {
  assert.deepEqual(buildFollowUpItems(undefined), []);
  assert.deepEqual(
    buildFollowUpItems({
      [NAV_BADGE_HREFS.allocations]: 0,
      [NAV_BADGE_HREFS.expenses]: -1,
      [NAV_BADGE_HREFS.qris]: Number.NaN,
    }),
    [],
  );

  const items = buildFollowUpItems({
    [NAV_BADGE_HREFS.staffRegistrations]: 1,
    [NAV_BADGE_HREFS.expenses]: 4,
    [NAV_BADGE_HREFS.allocations]: 10,
    [NAV_BADGE_HREFS.settlements]: 0,
  });

  assert.deepEqual(
    items.map((item) => ({ href: item.href, label: item.label, count: item.count })),
    [
      { href: NAV_BADGE_HREFS.allocations, label: "Alokasi stok", count: 10 },
      { href: NAV_BADGE_HREFS.expenses, label: "Setujui pengeluaran", count: 4 },
      { href: NAV_BADGE_HREFS.staffRegistrations, label: "Pendaftaran staff", count: 1 },
    ],
  );
  for (const item of items) {
    const action = FOLLOW_UP_ACTIONS.find((entry) => entry.href === item.href);
    assert.ok(action);
    assert.equal(item.description, action.description);
  }
});

test("getPendingNavBadges mengembalikan {} tanpa permission approvals:manage", async (t) => {
  // Modul query menginisialisasi pool saat diimpor, jadi butuh DATABASE_URL.
  if (!process.env.DATABASE_URL) {
    t.skip("DATABASE_URL tidak diset");
    return;
  }

  const { getPendingNavBadges } = await import("../src/queries/nav-badges");

  assert.deepEqual(await getPendingNavBadges("STAFF_PENJUALAN"), {});
  assert.deepEqual(
    Object.keys(await getPendingNavBadges("STAFF_PRODUKSI")).filter(
      (href) => href !== NAV_BADGE_HREFS.handovers,
    ),
    [],
  );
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
