// Unit test master data metode pembayaran (helper MDR & validasi Zod). Tanpa DB:
// node --import tsx --test tests/payment-methods.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  bpsToPercent,
  calculatePaymentFee,
  formatFeePercent,
  percentToBps,
} from "../src/lib/payment-method";
import {
  paymentMethodCreateSchema,
  paymentMethodUpdateSchema,
  transactionSchema,
} from "../src/lib/validation";

test("konversi persen <-> basis points dan hitung biaya MDR", () => {
  assert.equal(percentToBps(0), 0);
  assert.equal(percentToBps(0.7), 70);
  assert.equal(percentToBps(20), 2000);
  assert.equal(percentToBps(150), 10_000);

  assert.equal(bpsToPercent(70), 0.7);
  assert.equal(bpsToPercent(2000), 20);
  assert.equal(formatFeePercent(0), "0%");
  assert.equal(formatFeePercent(70), "0,7%");
  assert.equal(formatFeePercent(250), "2,5%");
  assert.equal(formatFeePercent(2000), "20%");

  assert.equal(calculatePaymentFee(100_000, 70), 700);
  assert.equal(calculatePaymentFee(50_000, 2000), 10_000);
  assert.equal(calculatePaymentFee(50_000, 0), 0);
});

test("paymentMethodCreateSchema menormalisasi kode dan menolak karakter ilegal", () => {
  const ok = paymentMethodCreateSchema.safeParse({
    code: " transfer-bca ",
    name: "Transfer BCA",
    kind: "NON_CASH",
    requireProofPhoto: true,
    requireReference: true,
    accountInfo: "BCA 1234567890 a.n. CIBOM",
    feePercentBps: 70,
    sortOrder: 2,
    isActive: true,
  });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.code, "TRANSFER_BCA");
    assert.equal(ok.data.feePercentBps, 70);
  }

  const badCode = paymentMethodCreateSchema.safeParse({
    code: "bca@123",
    name: "BCA",
    kind: "NON_CASH",
  });
  assert.equal(badCode.success, false);

  const badFee = paymentMethodUpdateSchema.safeParse({
    feePercentBps: 10_001,
  });
  assert.equal(badFee.success, false);
});

test("transactionSchema menerima paymentMethodId opsional dan tetap kompatibel tanpa itu", () => {
  const base = {
    items: [
      {
        shiftStockId: "11111111-1111-4111-8111-111111111111",
        quantity: 1,
      },
    ],
    paymentMethod: "QRIS" as const,
    cashReceived: 10_000,
  };

  assert.equal(transactionSchema.safeParse(base).success, true);
  assert.equal(
    transactionSchema.safeParse({
      ...base,
      paymentMethodId: "22222222-2222-4222-8222-222222222222",
    }).success,
    true,
  );
  assert.equal(
    transactionSchema.safeParse({
      ...base,
      paymentMethodId: "bukan-uuid",
    }).success,
    false,
  );
});
