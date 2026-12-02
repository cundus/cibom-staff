// Unit tests for shift physical stock count and actual settlement validation (L13, F04):
// node --env-file=.env --import tsx --test tests/shift-settlement.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { closeShiftSchema, settlementReviewSchema } from "../src/lib/validation";

test("closeShiftSchema validates closing cash and physical stock counts", () => {
  assert.equal(closeShiftSchema.safeParse({ closingCash: 150_000 }).success, true);

  const validWithCounts = closeShiftSchema.safeParse({
    closingCash: 150_000,
    stockCounts: [
      { shiftStockId: randomUUID(), physicalStock: 0 },
      { shiftStockId: randomUUID(), physicalStock: 12 },
    ],
  });
  assert.equal(validWithCounts.success, true);

  assert.equal(
    closeShiftSchema.safeParse({
      closingCash: 150_000,
      stockCounts: [{ shiftStockId: randomUUID(), physicalStock: -1 }],
    }).success,
    false,
    "negative physical stock must fail",
  );

  assert.equal(
    closeShiftSchema.safeParse({
      closingCash: 150_000,
      stockCounts: [{ shiftStockId: "not-a-uuid", physicalStock: 3 }],
    }).success,
    false,
  );
});

test("settlementReviewSchema validates actual settlement bounds and note", () => {
  assert.equal(
    settlementReviewSchema.safeParse({ actualSettlement: 0 }).success,
    true,
  );
  assert.equal(
    settlementReviewSchema.safeParse({
      actualSettlement: 225_000,
      note: "Diterima tunai lengkap",
    }).success,
    true,
  );
  assert.equal(
    settlementReviewSchema.safeParse({ actualSettlement: -5_000 }).success,
    false,
  );
  assert.equal(
    settlementReviewSchema.safeParse({ actualSettlement: 100.5 }).success,
    false,
  );
});
