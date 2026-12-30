import assert from "node:assert/strict";
import { test } from "node:test";
import { addMonths, monthRange, periodLabel, periodMode } from "../src/lib/period";

test("geser bulan melewati pergantian tahun", () => {
  assert.equal(addMonths("2026-12", 1), "2027-01");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  assert.equal(addMonths("2026-12", -24), "2024-12");
});

test("rentang bulan memakai tanggal terakhir yang benar", () => {
  assert.deepEqual(monthRange("2026-12"), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(monthRange("2028-02"), { from: "2028-02-01", to: "2028-02-29" });
});

test("cara pilih periode dikenali dari tanggalnya", () => {
  assert.equal(periodMode("2026-12-30", "2026-12-30"), "day");
  assert.equal(periodMode("2026-12-01", "2026-12-31"), "month");
  assert.equal(periodMode("2026-12-01", "2026-12-30"), "range");
  assert.equal(periodMode("2026-11-01", "2026-12-31"), "range");
});

test("nama periode tampil sesuai cara pilih", () => {
  assert.equal(periodLabel("2026-12-01", "2026-12-31"), "Desember 2026");
  assert.equal(periodLabel("2026-12-30", "2026-12-30"), "Rabu, 30 Desember 2026");
});
