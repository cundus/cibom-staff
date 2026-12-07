// Unit test aksi massal persetujuan (skema Zod, runner, dan format toast).
// Tanpa DB: node --import tsx --test tests/bulk-approval.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  formatBulkToastMessage,
  runBulkOperation,
} from "../src/lib/bulk-approval";
import {
  bulkExpenseReviewSchema,
  bulkMasterRequestReviewSchema,
  bulkQrisReviewSchema,
  bulkSettlementReviewSchema,
} from "../src/lib/validation";

const ID_1 = "11111111-1111-4111-8111-111111111111";
const ID_2 = "22222222-2222-4222-8222-222222222222";

test("skema bulk menerima payload valid", () => {
  assert.equal(
    bulkQrisReviewSchema.safeParse({
      ids: [ID_1, ID_2],
      decision: "VERIFIED",
      note: "Cocok dengan mutasi",
    }).success,
    true,
  );

  assert.equal(
    bulkExpenseReviewSchema.safeParse({
      ids: [ID_1],
      decision: "APPROVED",
    }).success,
    true,
  );

  assert.equal(
    bulkSettlementReviewSchema.safeParse({
      items: [{ shiftId: ID_1, actualSettlement: 150_000 }],
    }).success,
    true,
  );

  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids: [ID_1],
      decision: "APPROVED",
      note: "Sesuai pengajuan",
    }).success,
    true,
  );
});

test("skema bulk menolak daftar kosong", () => {
  assert.equal(
    bulkQrisReviewSchema.safeParse({ ids: [], decision: "VERIFIED" }).success,
    false,
  );
  assert.equal(
    bulkExpenseReviewSchema.safeParse({ ids: [], decision: "APPROVED" })
      .success,
    false,
  );
  assert.equal(
    bulkSettlementReviewSchema.safeParse({ items: [] }).success,
    false,
  );
  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids: [],
      decision: "APPROVED",
    }).success,
    false,
  );
});

test("skema bulk menolak lebih dari 100 item", () => {
  const ids = Array.from({ length: 101 }, () => ID_1);

  assert.equal(
    bulkQrisReviewSchema.safeParse({ ids, decision: "VERIFIED" }).success,
    false,
  );
  assert.equal(
    bulkExpenseReviewSchema.safeParse({ ids, decision: "APPROVED" }).success,
    false,
  );
  assert.equal(
    bulkSettlementReviewSchema.safeParse({
      items: ids.map((shiftId) => ({ shiftId, actualSettlement: 0 })),
    }).success,
    false,
  );
  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids,
      decision: "APPROVED",
    }).success,
    false,
  );
});

test("QRIS disputed dan pengeluaran ditolak wajib beralasan", () => {
  assert.equal(
    bulkQrisReviewSchema.safeParse({ ids: [ID_1], decision: "DISPUTED" })
      .success,
    false,
  );
  assert.equal(
    bulkQrisReviewSchema.safeParse({
      ids: [ID_1],
      decision: "DISPUTED",
      note: "   ",
    }).success,
    false,
  );
  assert.equal(
    bulkQrisReviewSchema.safeParse({
      ids: [ID_1],
      decision: "DISPUTED",
      note: "Dana tidak masuk",
    }).success,
    true,
  );

  assert.equal(
    bulkExpenseReviewSchema.safeParse({ ids: [ID_1], decision: "REJECTED" })
      .success,
    false,
  );
  assert.equal(
    bulkExpenseReviewSchema.safeParse({
      ids: [ID_1],
      decision: "REJECTED",
      note: "Nota tidak sesuai",
    }).success,
    true,
  );
});

test("penolakan pengajuan master wajib minimal 3 karakter", () => {
  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids: [ID_1],
      decision: "REJECTED",
    }).success,
    false,
  );
  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids: [ID_1],
      decision: "REJECTED",
      note: "ab",
    }).success,
    false,
  );
  assert.equal(
    bulkMasterRequestReviewSchema.safeParse({
      ids: [ID_1],
      decision: "REJECTED",
      note: "abc",
    }).success,
    true,
  );
});

test("runBulkOperation mencatat semua item yang berhasil", async () => {
  const processed: string[] = [];
  const result = await runBulkOperation(
    ["a", "b", "c"],
    (item) => item,
    async (item) => {
      processed.push(item);
    },
  );

  assert.deepEqual(processed, ["a", "b", "c"]);
  assert.deepEqual(result, { succeeded: ["a", "b", "c"], failed: [] });
});

test("runBulkOperation melanjutkan saat sebagian item gagal", async () => {
  const result = await runBulkOperation(
    ["a", "b", "c"],
    (item) => item,
    async (item) => {
      if (item === "b") throw new Error("gagal simpan");
    },
  );

  assert.deepEqual(result.succeeded, ["a", "c"]);
  assert.deepEqual(result.failed, [{ id: "b", error: "gagal simpan" }]);
});

test("runBulkOperation melaporkan semua item gagal dengan pesan default", async () => {
  const result = await runBulkOperation(
    ["a", "b"],
    (item) => item,
    async () => {
      throw "bukan error";
    },
  );

  assert.deepEqual(result.succeeded, []);
  assert.deepEqual(result.failed, [
    { id: "a", error: "Gagal memproses item" },
    { id: "b", error: "Gagal memproses item" },
  ]);
});

test("formatBulkToastMessage merangkum hasil sukses, sebagian, dan gagal", () => {
  assert.equal(
    formatBulkToastMessage("pengeluaran", "disetujui", {
      succeeded: ["a", "b", "c"],
      failed: [],
    }),
    "3 pengeluaran berhasil disetujui.",
  );

  assert.equal(
    formatBulkToastMessage("pengeluaran", "disetujui", {
      succeeded: ["a", "b"],
      failed: [{ id: "c", error: "Nota tidak valid" }],
    }),
    "2 pengeluaran berhasil disetujui, 1 gagal.",
  );

  assert.equal(
    formatBulkToastMessage("pengeluaran", "disetujui", {
      succeeded: [],
      failed: [
        { id: "a", error: "Nota tidak valid" },
        { id: "b", error: "Melebihi batas" },
      ],
    }),
    "Gagal memproses 2 pengeluaran: Nota tidak valid",
  );
});
