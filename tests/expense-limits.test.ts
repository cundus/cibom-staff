// Unit tests for expense amount limits and repeat/near-close anomaly detection (L16, F01):
// node --env-file=.env --import tsx --test tests/expense-limits.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_EXPENSE_LIMIT,
  detectExpenseAnomalies,
  effectiveExpenseLimit,
  isExpenseNearShiftClose,
} from "../src/lib/expense-rules";
import { parseExpenseListFilter } from "../src/lib/report-filter-params";
import { expenseCategorySchema, shiftExpenseSchema } from "../src/lib/validation";
import { randomUUID } from "node:crypto";

test("effectiveExpenseLimit falls back to default when category has no custom limit", () => {
  assert.equal(effectiveExpenseLimit(null), DEFAULT_EXPENSE_LIMIT);
  assert.equal(effectiveExpenseLimit(undefined), DEFAULT_EXPENSE_LIMIT);
  assert.equal(effectiveExpenseLimit(0), DEFAULT_EXPENSE_LIMIT);
  assert.equal(effectiveExpenseLimit(30_000), 30_000);
});

test("detectExpenseAnomalies flags above-limit, repeated, and near-close expenses", () => {
  assert.deepEqual(
    detectExpenseAnomalies({
      isAboveLimit: false,
      shiftExpenseCount: 1,
      createdAt: "2026-12-01T12:00:00+07:00",
      shiftClosedAt: "2026-12-01T17:00:00+07:00",
    }),
    [],
  );

  assert.deepEqual(
    detectExpenseAnomalies({
      isAboveLimit: true,
      shiftExpenseCount: 3,
      createdAt: "2026-12-01T16:40:00+07:00",
      shiftClosedAt: "2026-12-01T17:00:00+07:00",
    }),
    ["ABOVE_LIMIT", "REPEATED", "NEAR_CLOSE"],
  );

  assert.equal(
    isExpenseNearShiftClose(
      "2026-12-01T16:25:00+07:00",
      "2026-12-01T17:00:00+07:00",
    ),
    false,
    "35 minutes before close is outside the 30-minute window",
  );
});

test("schemas and report filter handle limitReason, maxAmount, and anomali=1", () => {
  const categoryId = randomUUID();
  const parsedExpense = shiftExpenseSchema.safeParse({
    categoryId,
    description: "Beli minyak goreng",
    amount: 120_000,
    limitReason: "  Stok habis mendadak  ",
  });
  assert.equal(parsedExpense.success, true);
  assert.equal(parsedExpense.data?.limitReason, "Stok habis mendadak");

  assert.equal(
    expenseCategorySchema.safeParse({ name: "Es & air", maxAmount: 30_000 }).success,
    true,
  );
  assert.equal(
    expenseCategorySchema.safeParse({ name: "Es & air", maxAmount: null }).success,
    true,
  );
  assert.equal(
    expenseCategorySchema.safeParse({ name: "Es & air", maxAmount: 500 }).success,
    false,
  );

  const filter = parseExpenseListFilter({ anomali: "1" });
  assert.equal(filter.flaggedOnly, true);
  assert.equal(filter.flaggedParam, "1");
});
