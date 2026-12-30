import assert from "node:assert/strict";
import { test } from "node:test";
import { runningCash } from "../src/lib/running-cash";

test("kas berjalan: tunai dikurangi pengeluaran yang dihitung", () => {
  assert.equal(
    runningCash(10_000, 200_000, [
      { status: "PENDING", amount: 30_000 },
      { status: "APPROVED", amount: 20_000 },
      { status: "REJECTED", amount: 50_000 },
      { status: "CANCELLED", amount: 70_000 },
    ]),
    160_000,
  );
  assert.equal(runningCash(0, 0, []), 0);
});
