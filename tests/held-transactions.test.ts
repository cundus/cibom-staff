// Unit test helper tunda transaksi POS. Tanpa DB:
// node --import tsx --test tests/held-transactions.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  createHeldTransaction,
  heldTransactionSummary,
  heldTransactionsStorageKey,
  MAX_HELD_TRANSACTIONS,
  parseHeldTransactions,
  resolveHeldTransactionToCart,
} from "../src/lib/held-transactions";

test("createHeldTransaction memberi label otomatis dan membersihkan spasi", () => {
  const tx = createHeldTransaction({
    items: [
      {
        shiftStockId: "st-1",
        productName: "Risoles",
        unitPrice: 5_000,
        quantity: 2,
      },
    ],
    label: "   ",
    note: "  ambil dompet dulu  ",
    nextSequence: 3,
    id: "held-1",
    now: new Date("2026-12-07T10:00:00.000Z"),
  });

  assert.equal(tx.id, "held-1");
  assert.equal(tx.label, "Pesanan #3");
  assert.equal(tx.note, "ambil dompet dulu");
  assert.equal(tx.createdAt, "2026-12-07T10:00:00.000Z");
  assert.deepEqual(heldTransactionSummary(tx), {
    itemCount: 2,
    total: 10_000,
  });
});

test("parseHeldTransactions menolak JSON rusak dan entri tidak valid", () => {
  assert.deepEqual(parseHeldTransactions(null), []);
  assert.deepEqual(parseHeldTransactions("bukan-json"), []);
  assert.deepEqual(parseHeldTransactions("{}"), []);

  const valid = createHeldTransaction({
    items: [
      {
        shiftStockId: "st-1",
        productName: "Es Teh",
        unitPrice: 4_000,
        quantity: 1,
      },
    ],
    label: "Mas Budi",
    nextSequence: 1,
    id: "held-ok",
  });

  const mixed = JSON.stringify([
    valid,
    { id: "bad-empty-items", label: "Kosong", note: null, items: [], createdAt: "2026-12-07T00:00:00.000Z" },
    { id: "bad-qty", label: "Minus", note: null, items: [{ shiftStockId: "st-1", productName: "X", unitPrice: 1000, quantity: 0 }], createdAt: "2026-12-07T00:00:00.000Z" },
  ]);

  const parsed = parseHeldTransactions(mixed);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, "held-ok");
  assert.equal(
    heldTransactionsStorageKey("shift-123"),
    "cibom:held-transactions:shift-123",
  );
  assert.equal(MAX_HELD_TRANSACTIONS, 20);
});

test("resolveHeldTransactionToCart menyesuaikan jumlah dengan sisa stok terbaru", () => {
  const held = createHeldTransaction({
    items: [
      { shiftStockId: "st-1", productName: "Risoles", unitPrice: 5_000, quantity: 4 },
      { shiftStockId: "st-2", productName: "Pastel", unitPrice: 6_000, quantity: 3 },
      { shiftStockId: "st-3", productName: "Es Jeruk", unitPrice: 7_000, quantity: 2 },
    ],
    label: "Antrian 1",
    nextSequence: 1,
    id: "held-resolve",
  });

  const resolved = resolveHeldTransactionToCart(held, [
    { id: "st-1", productName: "Risoles", remaining: 10 },
    { id: "st-2", productName: "Pastel", remaining: 1 },
    { id: "st-3", productName: "Es Jeruk", remaining: 0 },
  ]);

  assert.deepEqual(resolved.cart, { "st-1": 4, "st-2": 1 });
  assert.equal(resolved.restoredItemCount, 5);
  assert.deepEqual(resolved.adjustedItems, [
    { productName: "Pastel", requested: 3, available: 1 },
  ]);
  assert.deepEqual(resolved.unavailableItems, ["Es Jeruk"]);
});
