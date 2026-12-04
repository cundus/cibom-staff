// Unit tests for shift physical stock count and actual settlement validation (L13, F04):
// node --env-file=.env --import tsx --test tests/shift-settlement.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { jakartaDateKey } from "../src/lib/format";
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

test("settlementReviewSchema stores receivedDate as a WIB date without shifting the day", () => {
  const explicit = settlementReviewSchema.parse({
    actualSettlement: 225_000,
    receivedDate: "2026-12-03",
  });
  assert.ok(explicit.receivedDate instanceof Date);
  assert.equal(jakartaDateKey(explicit.receivedDate), "2026-12-03");
  assert.equal(
    explicit.receivedDate.toISOString(),
    "2026-12-02T17:00:00.000Z",
    "midnight WIB is 17:00 UTC the day before",
  );

  const fromIso = settlementReviewSchema.parse({
    actualSettlement: 0,
    receivedDate: "2026-12-03T10:30:00+07:00",
  });
  assert.equal(
    fromIso.receivedDate.toISOString(),
    "2026-12-03T03:30:00.000Z",
  );

  const before = Date.now();
  const defaulted = settlementReviewSchema.parse({ actualSettlement: 0 });
  assert.ok(defaulted.receivedDate instanceof Date);
  assert.ok(defaulted.receivedDate.getTime() >= before - 1000);
  assert.ok(defaulted.receivedDate.getTime() <= Date.now() + 1000);

  assert.equal(
    settlementReviewSchema.safeParse({
      actualSettlement: 0,
      receivedDate: "2026-02-31",
    }).success,
    false,
    "impossible calendar date is rejected",
  );
  assert.equal(
    settlementReviewSchema.safeParse({
      actualSettlement: 0,
      receivedDate: "bukan-tanggal",
    }).success,
    false,
  );
});
