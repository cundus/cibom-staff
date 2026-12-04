// Unit test helper pagination transaksi detail shift (H11). Tanpa DB:
// node --import tsx --test tests/shift-transactions.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_SHIFT_TX_PAGE_SIZE,
  MAX_SHIFT_TX_PAGE_SIZE,
  normalizeShiftTxPageSize,
  parseShiftTxPage,
  shiftTransactionPaging,
} from "../src/lib/shift-transactions";

test("parseShiftTxPage menerima angka valid dan menolak nilai tidak masuk akal", () => {
  assert.equal(parseShiftTxPage(undefined), 1);
  assert.equal(parseShiftTxPage(""), 1);
  assert.equal(parseShiftTxPage("2"), 2);
  assert.equal(parseShiftTxPage("007"), 7);
  assert.equal(parseShiftTxPage(["3", "9"]), 3);

  for (const invalid of ["0", "-2", "1.5", "abc", "1e3", "  "]) {
    assert.equal(parseShiftTxPage(invalid), 1, invalid);
  }
  assert.equal(parseShiftTxPage("0", 4), 4);
});

test("normalizeShiftTxPageSize memakai bawaan 50 dan membatasi ukuran maksimum", () => {
  assert.equal(DEFAULT_SHIFT_TX_PAGE_SIZE, 50);
  assert.equal(normalizeShiftTxPageSize(undefined), 50);
  assert.equal(normalizeShiftTxPageSize(0), 50);
  assert.equal(normalizeShiftTxPageSize(-10), 50);
  assert.equal(normalizeShiftTxPageSize(12.9), 12);
  assert.equal(normalizeShiftTxPageSize(MAX_SHIFT_TX_PAGE_SIZE + 1), MAX_SHIFT_TX_PAGE_SIZE);
});

test("shiftTransactionPaging menghitung offset dan rentang baris", () => {
  const first = shiftTransactionPaging(0, 1, 50);
  assert.deepEqual(first, {
    txPage: 1,
    txPageSize: 50,
    txTotalPages: 1,
    txOffset: 0,
    txFirst: 0,
    txLast: 0,
  });

  const page2 = shiftTransactionPaging(123, 2, 50);
  assert.equal(page2.txPage, 2);
  assert.equal(page2.txTotalPages, 3);
  assert.equal(page2.txOffset, 50);
  assert.equal(page2.txFirst, 51);
  assert.equal(page2.txLast, 100);

  const lastPage = shiftTransactionPaging(123, 3, 50);
  assert.equal(lastPage.txFirst, 101);
  assert.equal(lastPage.txLast, 123);
});

test("shiftTransactionPaging menjepit halaman di luar rentang ke halaman terakhir", () => {
  const tooFar = shiftTransactionPaging(10, 99, 50);
  assert.equal(tooFar.txPage, 1);
  assert.equal(tooFar.txOffset, 0);

  const manyPages = shiftTransactionPaging(201, 99, 50);
  assert.equal(manyPages.txTotalPages, 5);
  assert.equal(manyPages.txPage, 5);
  assert.equal(manyPages.txOffset, 200);
  assert.equal(manyPages.txFirst, 201);
  assert.equal(manyPages.txLast, 201);

  const zero = shiftTransactionPaging(201, 0, 50);
  assert.equal(zero.txPage, 1);
  assert.equal(zero.txOffset, 0);
});
