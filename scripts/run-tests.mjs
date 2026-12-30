/**
 * Test runner deterministik untuk H11.
 *
 * - `node scripts/run-tests.mjs unit` hanya menjalankan unit test murni yang
 *   tidak membutuhkan PostgreSQL maupun dev server. Daftarnya eksplisit agar
 *   penambahan test integrasi baru tidak diam-diam merusak `pnpm test`.
 * - `node scripts/run-tests.mjs all` menjalankan seluruh `tests/*.test.ts`
 *   (dipakai `pnpm test:integration` dengan DB & server lokal).
 */
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TESTS_DIR = path.join(ROOT, "tests");

const UNIT_TESTS = [
  "tests/attendance.test.ts",
  "tests/audit-filters.test.ts",
  "tests/bulk-approval.test.ts",
  "tests/business-units.test.ts",
  "tests/expense-limits.test.ts",
  "tests/held-transactions.test.ts",
  "tests/inventory.test.ts",
  "tests/nav-badges.test.ts",
  "tests/payment-methods.test.ts",
  "tests/period.test.ts",
  "tests/push-notifications.test.ts",
  "tests/qris-reconciliation.test.ts",
  "tests/shift-settlement.test.ts",
  "tests/shift-transactions.test.ts",
  "tests/staff-registration-and-password.test.ts",
  "tests/storage.test.ts",
];

const mode = process.argv[2] ?? "unit";
if (mode !== "unit" && mode !== "all") {
  console.error(`Mode test tidak dikenal: ${mode} (pakai "unit" atau "all")`);
  process.exit(1);
}

const testFiles =
  mode === "unit"
    ? UNIT_TESTS
    : readdirSync(TESTS_DIR)
        .filter((file) => file.endsWith(".test.ts"))
        .sort()
        .map((file) => path.join("tests", file));

const result = spawnSync(
  process.execPath,
  ["--import", "tsx", "--test", ...testFiles],
  { cwd: ROOT, env: process.env, stdio: "inherit" },
);

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
