// Unit tests for QRIS reference validation and reconciliation rules (L12, F03):
// node --env-file=.env --import tsx --test tests/qris-reconciliation.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { parseTransactionListFilter } from "../src/lib/report-filter-params";
import { qrisReviewSchema, transactionSchema } from "../src/lib/validation";

test("transactionSchema accepts optional clean QRIS reference and rejects invalid characters", () => {
  const base = {
    items: [{ shiftStockId: randomUUID(), quantity: 2 }],
    paymentMethod: "QRIS" as const,
    cashReceived: 20_000,
  };

  const withoutRef = transactionSchema.safeParse(base);
  assert.equal(withoutRef.success, true);
  assert.equal(withoutRef.data?.qrisReference, undefined);

  const blankRef = transactionSchema.safeParse({ ...base, qrisReference: "   " });
  assert.equal(blankRef.success, true);
  assert.equal(blankRef.data?.qrisReference, undefined);

  const withRef = transactionSchema.safeParse({
    ...base,
    qrisReference: "  RRN-412398/0012  ",
  });
  assert.equal(withRef.success, true);
  assert.equal(withRef.data?.qrisReference, "RRN-412398/0012");

  assert.equal(
    transactionSchema.safeParse({ ...base, qrisReference: "<script>alert(1)</script>" })
      .success,
    false,
  );
  assert.equal(
    transactionSchema.safeParse({ ...base, qrisReference: "A".repeat(65) }).success,
    false,
  );
});

test("qrisReviewSchema enforces reason on DISPUTED and allows reference backfill", () => {
  assert.equal(qrisReviewSchema.safeParse({ decision: "VERIFIED" }).success, true);
  const verifiedWithRef = qrisReviewSchema.safeParse({
    decision: "VERIFIED",
    reference: " 987654321 ",
  });
  assert.equal(verifiedWithRef.success, true);
  assert.equal(verifiedWithRef.data?.reference, "987654321");

  assert.equal(
    qrisReviewSchema.safeParse({ decision: "DISPUTED" }).success,
    false,
    "DISPUTED must provide a reason",
  );
  assert.equal(
    qrisReviewSchema.safeParse({
      decision: "DISPUTED",
      note: "Tidak ada di mutasi rekening BCA",
    }).success,
    true,
  );
});

test("parseTransactionListFilter maps query params cleanly", () => {
  assert.deepEqual(parseTransactionListFilter({}), {
    paymentMethod: undefined,
    qrisParam: undefined,
    qrisStatus: undefined,
    missingRefOnly: false,
    missingRefParam: undefined,
  });

  assert.deepEqual(
    parseTransactionListFilter({ qris: "menunggu", tanpaRef: "1" }),
    {
      paymentMethod: "QRIS",
      qrisParam: "menunggu",
      qrisStatus: "PENDING",
      missingRefOnly: true,
      missingRefParam: "1",
    },
  );

  assert.deepEqual(parseTransactionListFilter({ qris: "invalid" }), {
    paymentMethod: undefined,
    qrisParam: undefined,
    qrisStatus: undefined,
    missingRefOnly: false,
    missingRefParam: undefined,
  });
});
