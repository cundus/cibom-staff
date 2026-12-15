// Unit test Fase 2 — inventori dapur (P02). Tanpa DB:
// node --import tsx --test tests/inventory.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  MOVEMENT_TYPE_LABELS,
  RAW_MATERIAL_CATEGORY_LABELS,
  computeConsumablesBenchmark,
  computeMovingAverageCostCents,
  computeProductMovingAverageHpp,
  computeRecipeCostSummary,
  formatStockQty,
  formatUnitCostCents,
  generateBatchCode,
  generateReturnBatchCode,
  inventoryValueCents,
  isConsumableExpenseCategoryName,
  isLowStock,
  isRawMaterialComplete,
  isWeighedOnPurchase,
  parsePurchaseQty,
  purchasePriceRise,
  purchaseUnitPrice,
  replayAverageCostCents,
  splitUsageQty,
  toUsageQty,
  movementTypeLabel,
  parseRupiahToCents,
  planFifoDeduction,
  rawMaterialCategoryLabel,
  RETURN_BATCH_PREFIX,
  returnBranchName,
  scaleRecipeItemsForQty,
  standardUnitContent,
} from "../src/lib/inventory";
import {
  materialUnitSchema,
  productRecipeUpsertSchema,
  productionBatchCreateSchema,
  productionBatchVoidSchema,
  rawMaterialAdjustSchema,
  rawMaterialPurchaseSchema,
  rawMaterialPurchaseVoidSchema,
  rawMaterialSchema,
  rawMaterialStockSettingsSchema,
  rawMaterialUpdateSchema,
  settlementReviewSchema,
} from "../src/lib/validation";
import {
  isProofFolder,
  isProofKeyInFolder,
  isSafeProofKey,
} from "../src/lib/proof-image";
import { hasPermission } from "../src/lib/permissions";

const JASUKE_ID = "22222222-2222-4222-8222-222222222222";
const PURCHASE_MATERIAL_ID = "33333333-3333-4333-8333-333333333333";
const SECOND_MATERIAL_ID = "44444444-4444-4444-8444-444444444444";
const PRODUCT_ID = "55555555-5555-4555-8555-555555555555";
const PURCHASE_PHOTO_KEY =
  "purchases/2026-12/123e4567-e89b-42d3-a456-426614174000.jpg";

test("batch retur dibedakan dari produksi dan menyimpan nama cabang asal", () => {
  assert.ok(generateReturnBatchCode("2026-12-13").startsWith(RETURN_BATCH_PREFIX));
  assert.ok(!generateBatchCode("2026-12-13").startsWith(RETURN_BATCH_PREFIX));
  assert.equal(
    returnBranchName(
      "[RETUR-SHIFT:b4fc406a-9211-4f86-9827-96c90098bc85] Retur sisa layak jual dari cabang TKI 03",
    ),
    "TKI 03",
  );
  assert.equal(returnBranchName("Produksi pagi"), null);
  assert.equal(returnBranchName(null), null);
});

test("label kategori bahan baku ramah dibaca", () => {
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.MAIN, "Bahan Produksi");
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.SEASONING, "Bumbu");
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.OIL, "Minyak");
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.PACKAGING, "Kemasan");
  assert.equal(rawMaterialCategoryLabel("MAIN"), "Bahan Produksi");
  assert.equal(rawMaterialCategoryLabel("UNKNOWN"), "UNKNOWN");
});

test("rawMaterialSchema: default aman & validasi satuan/konversi", () => {
  const minimal = rawMaterialSchema.safeParse({
    name: "Minyak Goreng",
    purchaseUnit: "jeriken",
    usageUnit: "ml",
  });
  assert.equal(minimal.success, true);
  if (minimal.success) {
    assert.equal(minimal.data.category, "MAIN");
    assert.equal(minimal.data.conversionFactor, null);
    assert.equal(minimal.data.usedIn, "KITCHEN");
    assert.equal(isRawMaterialComplete(minimal.data), false);
    assert.equal(minimal.data.businessUnitId, undefined);
  }

  const complete = rawMaterialSchema.safeParse({
    name: "Tepung Bumbu",
    category: "CONSUMABLE",
    purchaseUnit: "kg",
    usageUnit: "gram",
    conversionFactor: 1000,
    // Stok & harga bukan bagian data barang, jadi diabaikan bila ikut terkirim.
    minStockQty: 2500,
    avgUnitCostCents: 1250,
    businessUnitId: JASUKE_ID,
  });
  assert.equal(complete.success, true);
  if (complete.success) {
    assert.equal(complete.data.category, "CONSUMABLE");
    assert.equal(complete.data.conversionFactor, 1000);
    assert.equal(isRawMaterialComplete(complete.data), true);
    assert.equal("minStockQty" in complete.data, false);
    assert.equal("avgUnitCostCents" in complete.data, false);
    assert.equal(complete.data.businessUnitId, JASUKE_ID);
  }

  const shared = rawMaterialSchema.safeParse({
    name: "Plastik Pack",
    category: "PACKAGING",
    purchaseUnit: "pak",
    usageUnit: "pcs",
    conversionFactor: 100,
    businessUnitId: "",
  });
  assert.equal(shared.success, true);
  if (shared.success) assert.equal(shared.data.businessUnitId, null);
});

test("rawMaterialSchema menolak konversi/stok/biaya tidak valid", () => {
  const base = {
    name: "Gula Pasir",
    purchaseUnit: "kg",
    usageUnit: "gram",
  };

  assert.equal(
    rawMaterialSchema.safeParse({ ...base, conversionFactor: 0 }).success,
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, conversionFactor: 1.5 }).success,
    false,
  );
  const settings = { minStockQty: 2500, avgUnitCostCents: 1250 };
  assert.equal(rawMaterialStockSettingsSchema.safeParse(settings).success, true);
  for (const invalid of [{ minStockQty: -1 }, { avgUnitCostCents: -1 }]) {
    assert.equal(
      rawMaterialStockSettingsSchema.safeParse({ ...settings, ...invalid })
        .success,
      false,
    );
  }
  // Satuan boleh kosong, tetapi barang ditandai belum lengkap.
  const withoutUnit = rawMaterialSchema.safeParse({
    ...base,
    purchaseUnit: "",
    conversionFactor: 1000,
  });
  assert.equal(withoutUnit.success, true);
  if (withoutUnit.success) {
    assert.equal(isRawMaterialComplete(withoutUnit.data), false);
  }
  // Satuan baru dinormalkan agar "Kg" dan "kg" tidak tercampur.
  assert.equal(materialUnitSchema.parse({ name: " Karung " }).name, "karung");
  assert.equal(materialUnitSchema.safeParse({ name: " " }).success, false);
  assert.deepEqual(standardUnitContent("kg"), { usageUnit: "gram", factor: 1000 });
  assert.equal(standardUnitContent("bungkus"), null);
  // Barang yang ditimbang saat beli: gram ke gram, dan datanya lengkap.
  const weighed = { purchaseUnit: "gram", usageUnit: "gram", conversionFactor: 1 };
  assert.equal(isWeighedOnPurchase(weighed), true);
  assert.equal(isRawMaterialComplete(weighed), true);
  assert.equal(isWeighedOnPurchase({ ...weighed, purchaseUnit: "kg", conversionFactor: 1000 }), false);
  assert.equal(
    isWeighedOnPurchase({ purchaseUnit: "tabung", usageUnit: "tabung", conversionFactor: 1 }),
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, usedIn: "GUDANG" }).success,
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, category: "FROZEN" }).success,
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, businessUnitId: "jasuke" }).success,
    false,
  );
});

test("rawMaterialUpdateSchema mewajibkan isActive boolean", () => {
  const base = {
    name: "Gula Pasir",
    purchaseUnit: "kg",
    usageUnit: "gram",
    conversionFactor: 1000,
  };

  assert.equal(
    rawMaterialUpdateSchema.safeParse({ ...base, isActive: true }).success,
    true,
  );
  assert.equal(rawMaterialUpdateSchema.safeParse(base).success, false);
});

test("rawMaterialAdjustSchema: stok >= 0 & alasan minimal 5 karakter", () => {
  const valid = rawMaterialAdjustSchema.safeParse({
    newStockQty: 2500,
    reason: "Hasil hitung fisik",
  });
  assert.equal(valid.success, true);

  assert.equal(
    rawMaterialAdjustSchema.safeParse({ newStockQty: -1, reason: "Hitung ulang" })
      .success,
    false,
  );
  assert.equal(
    rawMaterialAdjustSchema.safeParse({ newStockQty: 10, reason: "abc" })
      .success,
    false,
  );
  assert.equal(
    rawMaterialAdjustSchema.safeParse({ newStockQty: 10.5, reason: "Hitung ulang" })
      .success,
    false,
  );
});

test("formatUnitCostCents menampilkan sen rupiah tanpa float drift", () => {
  assert.equal(formatUnitCostCents(1250), "Rp 12,50");
  assert.equal(formatUnitCostCents(1500), "Rp 15");
  assert.equal(formatUnitCostCents(0), "Rp 0");
  assert.equal(formatUnitCostCents(1255), "Rp 12,55");
  assert.equal(formatUnitCostCents(1_234_567), "Rp 12.345,67");
});

test("format stok ganda menampilkan satuan pakai + estimasi satuan beli", () => {
  assert.equal(
    formatStockQty(2500, 1000, "gram", "kg"),
    "2.500 gram (2,5 kg)",
  );
  assert.equal(formatStockQty(1250, 1000, "gram", "kg"), "1.250 gram (1,25 kg)");
  assert.equal(formatStockQty(500, 1, "pcs", "pack"), "500 pcs");
  assert.equal(formatStockQty(0, 1000, "gram", "kg"), "0 gram");
});

test("isLowStock & inventoryValueCents konsisten untuk KPI", () => {
  assert.equal(isLowStock(100, 250), true);
  assert.equal(isLowStock(250, 250), true);
  assert.equal(isLowStock(251, 250), false);
  assert.equal(inventoryValueCents(2500, 1250), 3_125_000);
  assert.equal(inventoryValueCents(0, 1250), 0);
});

test("computeMovingAverageCostCents menghitung rata-rata tertimbang", () => {
  // Stok kosong: biaya mengikuti barang masuk.
  assert.equal(computeMovingAverageCostCents(0, 0, 1000, 1_500_000), 1500);

  // 1.000 unit @ Rp 10 + 1.000 unit dengan total Rp 30.000 → Rp 20/unit.
  assert.equal(
    computeMovingAverageCostCents(1000, 1000, 1000, 3_000_000),
    2000,
  );

  // Pembulatan ke sen terdekat.
  assert.equal(computeMovingAverageCostCents(3, 100, 1, 451), 188);

  // Qty masuk tidak valid: biaya lama dipertahankan.
  assert.equal(computeMovingAverageCostCents(500, 1750, 0, 0), 1750);
});

test("replayAverageCostCents mengabaikan nota yang dibatalkan", () => {
  const start = { stockQty: 100, avgUnitCostCents: 1000 };
  const events = [
    { kind: "PURCHASE", purchaseId: "a", qty: 100, totalCostCents: 1_000_000 },
    { kind: "STOCK", qtyDelta: -100 },
    { kind: "PURCHASE", purchaseId: "b", qty: 100, totalCostCents: 300_000 },
  ] as const;
  assert.equal(replayAverageCostCents(start, [...events], new Set()), 4250);
  assert.equal(replayAverageCostCents(start, [...events], new Set(["a"])), 3000);
  // Harga yang diatur manual sesudahnya tetap berlaku.
  assert.equal(
    replayAverageCostCents(
      start,
      [...events, { kind: "PRICE_SET", avgUnitCostCents: 1234 }],
      new Set(["a"]),
    ),
    1234,
  );
});

test("purchasePriceRise hanya memberi tahu saat harga naik", () => {
  const pak = { purchaseUnit: "pak", usageUnit: "lembar", conversionFactor: 84 };
  const last = { totalCost: 15_000, usageQty: 84 };
  assert.deepEqual(
    purchasePriceRise(pak, { totalCost: 34_000, usageQty: 168 }, last),
    { amount: 2000, percent: 13, unit: "pak" },
  );
  for (const totalCost of [15_000, 14_000, 15_100]) {
    assert.equal(purchasePriceRise(pak, { totalCost, usageQty: 84 }, last), null);
  }
  assert.equal(
    purchasePriceRise(pak, last, { totalCost: 0, usageQty: 1 }),
    null,
  );
});

test("parseRupiahToCents menerima desimal Indonesia dan titik ribuan", () => {
  assert.equal(parseRupiahToCents("12,50"), 1250);
  assert.equal(parseRupiahToCents("12.5"), 1250);
  assert.equal(parseRupiahToCents("12,5"), 1250);
  assert.equal(parseRupiahToCents("1.500"), 150_000);
  assert.equal(parseRupiahToCents("15"), 1500);
  assert.equal(parseRupiahToCents(""), 0);
  assert.equal(parseRupiahToCents(-5), 0);
});

test("permission inventori baru mengikuti matriks RBAC", () => {
  assert.equal(hasPermission("STAFF_PRODUKSI", "inventory:view"), true);
  assert.equal(hasPermission("STAFF_PRODUKSI", "inventory:manage"), false);
  assert.equal(hasPermission("STAFF_PRODUKSI", "production:operate"), true);

  for (const role of ["ADMIN", "OWNER", "DEVELOPER"] as const) {
    assert.equal(hasPermission(role, "inventory:view"), true, role);
    assert.equal(hasPermission(role, "inventory:manage"), true, role);
    assert.equal(hasPermission(role, "production:operate"), true, role);
  }

  assert.equal(hasPermission("STAFF_PENJUALAN", "inventory:view"), false);
  assert.equal(hasPermission("STAFF_PENJUALAN", "production:operate"), false);
});

const purchaseItem = {
  rawMaterialId: PURCHASE_MATERIAL_ID,
  purchaseQty: 2,
  totalCost: 50_000,
};

test("rawMaterialPurchaseSchema: default aman & validasi nota belanja", () => {
  const minimal = rawMaterialPurchaseSchema.safeParse({
    items: [purchaseItem],
  });
  assert.equal(minimal.success, true);
  if (minimal.success) {
    assert.equal(minimal.data.paymentMethod, "CASH");
    assert.equal(minimal.data.recordToFinance, true);
    assert.equal(minimal.data.purchaseDate, undefined);
    assert.equal(minimal.data.supplierName, undefined);
  }

  const complete = rawMaterialPurchaseSchema.safeParse({
    purchaseDate: "2026-12-08",
    supplierName: "  Pasar Induk  ",
    businessUnitId: "",
    paymentMethod: "QRIS",
    receiptPhotoKey: PURCHASE_PHOTO_KEY,
    note: "  Nota nomor 12  ",
    recordToFinance: false,
    items: [
      purchaseItem,
      {
        rawMaterialId: SECOND_MATERIAL_ID,
        purchaseQty: 1,
        totalCost: 25_000,
      },
    ],
  });
  assert.equal(complete.success, true);
  if (complete.success) {
    assert.equal(complete.data.purchaseDate, "2026-12-08");
    assert.equal(complete.data.supplierName, "Pasar Induk");
    assert.equal(complete.data.businessUnitId, null);
    assert.equal(complete.data.paymentMethod, "QRIS");
    assert.equal(complete.data.receiptPhotoKey, PURCHASE_PHOTO_KEY);
    assert.equal(complete.data.note, "Nota nomor 12");
    assert.equal(complete.data.recordToFinance, false);
  }
});

test("rawMaterialPurchaseSchema menolak item kosong, tanggal palsu, & duplikat", () => {
  const base = { items: [purchaseItem] };

  assert.equal(rawMaterialPurchaseSchema.safeParse({ items: [] }).success, false);
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      items: [{ ...purchaseItem, purchaseQty: 0 }],
    }).success,
    false,
  );
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      items: [{ ...purchaseItem, purchaseQty: 1.2345 }],
    }).success,
    false,
  );
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      items: [{ ...purchaseItem, totalCost: 0 }],
    }).success,
    false,
  );
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      purchaseDate: "2026-02-31",
    }).success,
    false,
  );
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      supplierName: "x".repeat(121),
    }).success,
    false,
  );
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      ...base,
      items: [purchaseItem, purchaseItem],
    }).success,
    false,
  );
});

test("rawMaterialPurchaseSchema mengunci foto nota ke folder purchases", () => {
  const withExpensePhoto = rawMaterialPurchaseSchema.safeParse({
    items: [purchaseItem],
    receiptPhotoKey:
      "expenses/2026-12/123e4567-e89b-42d3-a456-426614174000.jpg",
  });
  assert.equal(withExpensePhoto.success, false);

  const withPurchasePhoto = rawMaterialPurchaseSchema.safeParse({
    items: [purchaseItem],
    receiptPhotoKey: PURCHASE_PHOTO_KEY,
  });
  assert.equal(withPurchasePhoto.success, true);
});

test("rawMaterialPurchaseVoidSchema mewajibkan alasan minimal 10 karakter", () => {
  assert.equal(
    rawMaterialPurchaseVoidSchema.safeParse({ reason: "Salah input total" })
      .success,
    true,
  );
  assert.equal(
    rawMaterialPurchaseVoidSchema.safeParse({ reason: "pendek" }).success,
    false,
  );
});

test("productRecipeUpsertSchema valid & menolak bahan duplikat", () => {
  const valid = productRecipeUpsertSchema.safeParse({
    productId: PRODUCT_ID,
    batchYield: 50,
    notes: "",
    syncProductHpp: true,
    items: [
      { rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 1000 },
      { rawMaterialId: SECOND_MATERIAL_ID, qtyRequired: 250 },
    ],
  });
  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.batchYield, 50);
    assert.equal(valid.data.notes, undefined);
    assert.equal(valid.data.syncProductHpp, true);
  }

  const duplicate = productRecipeUpsertSchema.safeParse({
    productId: PRODUCT_ID,
    batchYield: 1,
    items: [
      { rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 10 },
      { rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 20 },
    ],
  });
  assert.equal(duplicate.success, false);

  assert.equal(
    productRecipeUpsertSchema.safeParse({
      productId: PRODUCT_ID,
      batchYield: 0,
      items: [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 10 }],
    }).success,
    false,
  );
  assert.equal(
    productRecipeUpsertSchema.safeParse({
      productId: PRODUCT_ID,
      batchYield: 1,
      items: [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 0 }],
    }).success,
    false,
  );
});

test("computeRecipeCostSummary menghitung total batch & HPP per unit", () => {
  const summary = computeRecipeCostSummary(
    [
      { qtyRequired: 1000, avgUnitCostCents: 1250 },
      { qtyRequired: 250, avgUnitCostCents: 333 },
    ],
    50,
  );

  assert.equal(summary.totalBatchCostCents, 1_333_250);
  assert.equal(summary.totalBatchCostRupiah, 13_333);
  assert.equal(summary.unitHppCents, 26_665);
  assert.equal(summary.unitHppRupiah, 267);

  // Biaya pecahan sen & pembulatan rupiah.
  assert.deepEqual(computeRecipeCostSummary([], 10), {
    totalBatchCostCents: 0,
    totalBatchCostRupiah: 0,
    unitHppCents: 0,
    unitHppRupiah: 0,
  });
  const fractional = computeRecipeCostSummary(
    [{ qtyRequired: 1, avgUnitCostCents: 125 }],
    2,
  );
  assert.equal(fractional.totalBatchCostCents, 125);
  assert.equal(fractional.unitHppCents, 63);
  assert.equal(fractional.unitHppRupiah, 1);

  // Biaya per satuan pecahan sen tidak dibulatkan sebelum dikalikan qty.
  const fractionalCents = computeRecipeCostSummary(
    [{ qtyRequired: 10, avgUnitCostCents: 12.5 }],
    1,
  );
  assert.equal(fractionalCents.totalBatchCostCents, 125);
  assert.equal(fractionalCents.unitHppCents, 125);

  // Batch yield tidak valid diperlakukan sebagai 1 agar tidak NaN/Infinity.
  const safeYield = computeRecipeCostSummary(
    [{ qtyRequired: 10, avgUnitCostCents: 100 }],
    0,
  );
  assert.equal(safeYield.unitHppCents, 1_000);
});

test("folder purchases valid untuk foto nota belanja", () => {
  assert.equal(isProofFolder("purchases"), true);
  assert.equal(isSafeProofKey(PURCHASE_PHOTO_KEY), true);
  assert.equal(isProofKeyInFolder(PURCHASE_PHOTO_KEY, "purchases"), true);
  assert.equal(isProofKeyInFolder(PURCHASE_PHOTO_KEY, "expenses"), false);
  assert.equal(
    isSafeProofKey(
      "expenses/2026-12/123e4567-e89b-42d3-a456-426614174000.jpg",
    ),
    true,
  );
  assert.equal(isProofFolder("secrets"), false);
});

// ---------------------------------------------------------------------------
// P05 — Pencatatan produksi harian & stock batch
// ---------------------------------------------------------------------------

const productionMaterial = {
  rawMaterialId: PURCHASE_MATERIAL_ID,
  qtyUsed: 1000,
};

test("productionBatchCreateSchema: default aman & mode output fisik", () => {
  const minimal = productionBatchCreateSchema.safeParse({
    productId: PRODUCT_ID,
    qtyProduced: 50,
  });
  assert.equal(minimal.success, true);
  if (minimal.success) {
    assert.equal(minimal.data.qtyRejected, 0);
    assert.deepEqual(minimal.data.materials, []);
    assert.equal(minimal.data.productionDate, undefined);
    assert.equal(minimal.data.note, undefined);
  }

  const complete = productionBatchCreateSchema.safeParse({
    productId: PRODUCT_ID,
    productionDate: "2026-12-08",
    qtyProduced: 48,
    qtyRejected: 2,
    note: "  Batch pagi  ",
    materials: [
      productionMaterial,
      { rawMaterialId: SECOND_MATERIAL_ID, qtyUsed: 250 },
    ],
  });
  assert.equal(complete.success, true);
  if (complete.success) {
    assert.equal(complete.data.productionDate, "2026-12-08");
    assert.equal(complete.data.qtyProduced, 48);
    assert.equal(complete.data.qtyRejected, 2);
    assert.equal(complete.data.note, "Batch pagi");
    assert.equal(complete.data.materials.length, 2);
  }
});

test("productionBatchCreateSchema menolak qty tidak valid, tanggal palsu, & bahan duplikat", () => {
  const base = {
    productId: PRODUCT_ID,
    qtyProduced: 10,
  };

  assert.equal(
    productionBatchCreateSchema.safeParse({ ...base, qtyProduced: 0 }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({ ...base, qtyProduced: 1.5 }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({ ...base, qtyRejected: -1 }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({ ...base, productId: "produk" })
      .success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({
      ...base,
      productionDate: "2026-02-31",
    }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({
      ...base,
      note: "x".repeat(301),
    }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({
      ...base,
      materials: [
        productionMaterial,
        { ...productionMaterial, qtyUsed: 500 },
      ],
    }).success,
    false,
  );
  assert.equal(
    productionBatchCreateSchema.safeParse({
      ...base,
      materials: [{ ...productionMaterial, qtyUsed: 0 }],
    }).success,
    false,
  );
});

test("productionBatchVoidSchema mewajibkan alasan minimal 10 karakter", () => {
  assert.equal(
    productionBatchVoidSchema.safeParse({
      reason: "Salah pilih produk",
    }).success,
    true,
  );
  assert.equal(
    productionBatchVoidSchema.safeParse({ reason: "pendek" }).success,
    false,
  );
});

test("scaleRecipeItemsForQty proporsional, dibulatkan ke atas, minimal 1", () => {
  const scaled = scaleRecipeItemsForQty(
    [
      { rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 1000 },
      { rawMaterialId: SECOND_MATERIAL_ID, qtyRequired: 1 },
    ],
    50,
    25,
  );
  assert.deepEqual(scaled, [
    { rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 500 },
    { rawMaterialId: SECOND_MATERIAL_ID, qtyRequired: 1 },
  ]);

  // Sisa pembagian dibulatkan ke atas agar bahan tidak kurang.
  assert.deepEqual(
    scaleRecipeItemsForQty(
      [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 100 }],
      3,
      4,
    ),
    [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 134 }],
  );

  // Target sama dengan yield menghasilkan nilai resep apa adanya.
  assert.deepEqual(
    scaleRecipeItemsForQty(
      [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 250 }],
      50,
      50,
    ),
    [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 250 }],
  );

  // Target 0 atau yield tidak valid tidak menghasilkan pemakaian.
  assert.deepEqual(
    scaleRecipeItemsForQty(
      [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 250 }],
      50,
      0,
    ),
    [],
  );
  assert.deepEqual(
    scaleRecipeItemsForQty(
      [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 10 }],
      0,
      10,
    ),
    [{ rawMaterialId: PURCHASE_MATERIAL_ID, qtyRequired: 100 }],
  );
});

test("computeProductMovingAverageHpp merata-ratakan stok jadi & batch baru", () => {
  // Stok jadi kosong: HPP mengikuti biaya batch baru.
  assert.equal(computeProductMovingAverageHpp(0, 0, 50, 500_000), 10_000);

  // 100 pcs @ Rp 8.000 + 50 pcs dengan total biaya Rp 550.000.
  assert.equal(
    computeProductMovingAverageHpp(100, 8000, 50, 550_000),
    9000,
  );

  // Pembulatan ke rupiah terdekat.
  assert.equal(computeProductMovingAverageHpp(2, 1000, 1, 2500), 1500);
  assert.equal(computeProductMovingAverageHpp(1, 1000, 1, 1001), 1001);

  // Qty / biaya batch tidak valid: HPP lama dipertahankan.
  assert.equal(computeProductMovingAverageHpp(25, 7500, 0, 0), 7500);
  assert.equal(computeProductMovingAverageHpp(0, 0, 0, 0), 0);
});

test("generateBatchCode memakai format PRD-YYYYMMDD-XXXXXX", () => {
  assert.equal(
    generateBatchCode("2026-12-08", "a1b2c3"),
    "PRD-20261208-A1B2C3",
  );
  assert.equal(
    generateBatchCode("2026-12-08", "abc"),
    "PRD-20261208-ABC000",
  );
  const generated = generateBatchCode("2026-12-08");
  assert.match(generated, /^PRD-20261208-[0-9A-F]{6}$/);
});

// ---------------------------------------------------------------------------
// P06 — Integrasi distribusi cabang FIFO & retur tutup shift
// ---------------------------------------------------------------------------

test("planFifoDeduction mengambil dari satu batch lebih dulu", () => {
  assert.deepEqual(
    planFifoDeduction([{ id: "batch-a", qtyRemaining: 10 }], 4),
    {
      deductions: [{ batchId: "batch-a", qty: 4 }],
      primaryBatchId: "batch-a",
      totalDeducted: 4,
      shortfall: 0,
    },
  );
});

test("planFifoDeduction melintasi beberapa batch sesuai urutan FIFO", () => {
  const batches = [
    { id: "batch-a", qtyRemaining: 3 },
    { id: "batch-b", qtyRemaining: 5 },
    { id: "batch-c", qtyRemaining: 2 },
  ];

  assert.deepEqual(planFifoDeduction(batches, 6), {
    deductions: [
      { batchId: "batch-a", qty: 3 },
      { batchId: "batch-b", qty: 3 },
    ],
    primaryBatchId: "batch-a",
    totalDeducted: 6,
    shortfall: 0,
  });

  assert.deepEqual(planFifoDeduction(batches, 10), {
    deductions: [
      { batchId: "batch-a", qty: 3 },
      { batchId: "batch-b", qty: 5 },
      { batchId: "batch-c", qty: 2 },
    ],
    primaryBatchId: "batch-a",
    totalDeducted: 10,
    shortfall: 0,
  });
});

test("planFifoDeduction mencatat shortfall tanpa memblokir alokasi", () => {
  assert.deepEqual(
    planFifoDeduction(
      [
        { id: "batch-a", qtyRemaining: 3 },
        { id: "batch-b", qtyRemaining: 5 },
      ],
      12,
    ),
    {
      deductions: [
        { batchId: "batch-a", qty: 3 },
        { batchId: "batch-b", qty: 5 },
      ],
      primaryBatchId: "batch-a",
      totalDeducted: 8,
      shortfall: 4,
    },
  );
});

test("planFifoDeduction aman untuk stok 0 & batch kosong", () => {
  assert.deepEqual(
    planFifoDeduction(
      [
        { id: "batch-a", qtyRemaining: 0 },
        { id: "batch-b", qtyRemaining: 0 },
      ],
      5,
    ),
    {
      deductions: [],
      primaryBatchId: null,
      totalDeducted: 0,
      shortfall: 5,
    },
  );

  assert.deepEqual(planFifoDeduction([], 3), {
    deductions: [],
    primaryBatchId: null,
    totalDeducted: 0,
    shortfall: 3,
  });
});

test("planFifoDeduction melewati batch kosong & menangani qty tidak valid", () => {
  assert.deepEqual(
    planFifoDeduction(
      [
        { id: "batch-a", qtyRemaining: 0 },
        { id: "batch-b", qtyRemaining: 5 },
      ],
      2,
    ),
    {
      deductions: [{ batchId: "batch-b", qty: 2 }],
      primaryBatchId: "batch-b",
      totalDeducted: 2,
      shortfall: 0,
    },
  );

  assert.deepEqual(planFifoDeduction([{ id: "batch-a", qtyRemaining: 5 }], 0), {
    deductions: [],
    primaryBatchId: null,
    totalDeducted: 0,
    shortfall: 0,
  });
});

test("generateReturnBatchCode memakai format RET-YYYYMMDD-XXXXXX", () => {
  assert.equal(
    generateReturnBatchCode("2026-12-08", "a1b2c3"),
    "RET-20261208-A1B2C3",
  );
  assert.equal(
    generateReturnBatchCode("2026-12-08", "abc"),
    "RET-20261208-ABC000",
  );
  const generated = generateReturnBatchCode("2026-12-08");
  assert.match(generated, /^RET-20261208-[0-9A-F]{6}$/);
});

test("settlementReviewSchema mendukung returnToKitchen default true", () => {
  const defaulted = settlementReviewSchema.safeParse({ actualSettlement: 0 });
  assert.equal(defaulted.success, true);
  if (defaulted.success) assert.equal(defaulted.data.returnToKitchen, true);

  const optedOut = settlementReviewSchema.safeParse({
    actualSettlement: 125_000,
    returnToKitchen: false,
  });
  assert.equal(optedOut.success, true);
  if (optedOut.success) assert.equal(optedOut.data.returnToKitchen, false);

  assert.equal(
    settlementReviewSchema.safeParse({
      actualSettlement: 0,
      returnToKitchen: "ya",
    }).success,
    false,
  );
});

// ---------------------------------------------------------------------------
// P07 — Kartu stok bahan & laporan consumables per pcs per cabang
// ---------------------------------------------------------------------------

test("label tipe mutasi stok bahan ramah dibaca", () => {
  assert.equal(MOVEMENT_TYPE_LABELS.PURCHASE, "Belanja masuk");
  assert.equal(MOVEMENT_TYPE_LABELS.PURCHASE_VOID, "Batal belanja");
  assert.equal(MOVEMENT_TYPE_LABELS.PRODUCTION_USE, "Pakai produksi");
  assert.equal(MOVEMENT_TYPE_LABELS.PRODUCTION_VOID, "Batal produksi");
  assert.equal(MOVEMENT_TYPE_LABELS.ADJUSTMENT, "Stock opname");
  assert.equal(movementTypeLabel("ADJUSTMENT"), "Stock opname");
  assert.equal(movementTypeLabel("UNKNOWN"), "UNKNOWN");
});

test("isConsumableExpenseCategoryName mendeteksi bahan pendukung & kemasan", () => {
  const consumables = [
    "Minyak Goreng",
    "Bumbu Kering",
    "Plastik Pack",
    "Kemasan Box",
    "Gas Elpiji",
    "Tusuk Sate",
    "Cup Minuman",
    "Bahan Pendukung",
    "PACKAGING",
    "  minyak  ",
  ];
  for (const name of consumables) {
    assert.equal(isConsumableExpenseCategoryName(name), true, name);
  }

  const notConsumables = [
    "Gaji Staff",
    "Transportasi",
    "Sewa Tempat",
    "Listrik",
    "",
    "   ",
  ];
  for (const name of notConsumables) {
    assert.equal(isConsumableExpenseCategoryName(name), false, name);
  }
});

test("computeConsumablesBenchmark memakai rata-rata tertimbang pcs", () => {
  // Rata-rata sederhana antar cabang = (1.000 + 5.000) / 2 = 3.000,
  // tetapi bobot pcs menghasilkan 1.050.000 / 1.010 ≈ 1.040.
  const result = computeConsumablesBenchmark([
    {
      branchId: "branch-a",
      branchName: "Cabang A",
      businessUnitName: "Cimol",
      itemsSold: 1_000,
      shiftConsumableCost: 1_000_000,
    },
    {
      branchId: "branch-b",
      branchName: "Cabang B",
      businessUnitName: "Jasuke",
      itemsSold: 10,
      shiftConsumableCost: 50_000,
    },
  ]);

  assert.equal(result.totalItemsSold, 1_010);
  assert.equal(result.totalShiftConsumableCost, 1_050_000);
  assert.equal(result.overallAvgCostPerItem, 1_040);

  // Terurut dari biaya per pcs tertinggi.
  assert.deepEqual(
    result.rows.map((row) => row.branchId),
    ["branch-b", "branch-a"],
  );

  const branchA = result.rows[1];
  assert.equal(branchA.costPerItem, 1_000);
  assert.equal(branchA.variancePct, -4);
  assert.equal(branchA.isAboveBenchmark, false);

  const branchB = result.rows[0];
  assert.equal(branchB.costPerItem, 5_000);
  assert.equal(branchB.variancePct, 381);
  assert.equal(branchB.isAboveBenchmark, true);
  assert.equal(result.aboveBenchmarkCount, 1);
});

test("computeConsumablesBenchmark menandai cabang > 130% rata-rata", () => {
  const result = computeConsumablesBenchmark([
    {
      branchId: "hemat",
      branchName: "Cabang Hemat",
      businessUnitName: "Cimol",
      itemsSold: 100,
      shiftConsumableCost: 50_000, // 500 / pcs
    },
    {
      branchId: "wajar",
      branchName: "Cabang Wajar",
      businessUnitName: "Cimol",
      itemsSold: 100,
      shiftConsumableCost: 70_000, // 700 / pcs
    },
    {
      branchId: "boros",
      branchName: "Cabang Boros",
      businessUnitName: "Cimol",
      itemsSold: 100,
      shiftConsumableCost: 120_000, // 1.200 / pcs
    },
  ]);

  // Rata-rata = 240.000 / 300 = 800; ambang 130% = 1.040.
  assert.equal(result.overallAvgCostPerItem, 800);
  assert.deepEqual(
    result.rows.map((row) => [row.branchId, row.costPerItem, row.isAboveBenchmark]),
    [
      ["boros", 1_200, true],
      ["wajar", 700, false],
      ["hemat", 500, false],
    ],
  );
  assert.equal(result.aboveBenchmarkCount, 1);
});

test("computeConsumablesBenchmark aman untuk cabang tanpa penjualan", () => {
  const result = computeConsumablesBenchmark([
    {
      branchId: "sepi",
      branchName: "Cabang Sepi",
      businessUnitName: "Jasuke",
      itemsSold: 0,
      shiftConsumableCost: 7_500,
    },
    {
      branchId: "aktif",
      branchName: "Cabang Aktif",
      businessUnitName: "Jasuke",
      itemsSold: 50,
      shiftConsumableCost: 25_000,
    },
  ]);

  assert.equal(result.totalItemsSold, 50);
  // Biaya cabang sepi tetap masuk total (7.500 + 25.000) / 50 = 650.
  assert.equal(result.overallAvgCostPerItem, 650);

  const sepi = result.rows.find((row) => row.branchId === "sepi")!;
  assert.equal(sepi.costPerItem, 0);
  assert.equal(sepi.variancePct, -100);
  assert.equal(sepi.isAboveBenchmark, false);
  assert.equal(Number.isNaN(sepi.costPerItem), false);

  const aktif = result.rows.find((row) => row.branchId === "aktif")!;
  assert.equal(aktif.costPerItem, 500);
  assert.equal(aktif.variancePct, -23);
  assert.equal(aktif.isAboveBenchmark, false);
});

test("computeConsumablesBenchmark menangani data kosong & biaya nol", () => {
  const empty = computeConsumablesBenchmark([]);
  assert.deepEqual(empty, {
    rows: [],
    totalItemsSold: 0,
    totalShiftConsumableCost: 0,
    overallAvgCostPerItem: 0,
    aboveBenchmarkCount: 0,
  });

  const free = computeConsumablesBenchmark([
    {
      branchId: "gratis",
      branchName: "Cabang Gratis",
      businessUnitName: "Cimol",
      itemsSold: 20,
      shiftConsumableCost: 0,
    },
  ]);
  assert.equal(free.overallAvgCostPerItem, 0);
  assert.equal(free.rows[0].costPerItem, 0);
  assert.equal(free.rows[0].variancePct, 0);
  assert.equal(free.rows[0].isAboveBenchmark, false);
});

test("parsePurchaseQty menerima koma dan titik, menolak selain itu", () => {
  assert.equal(parsePurchaseQty("2,5"), 2.5);
  assert.equal(parsePurchaseQty("2.5"), 2.5);
  assert.equal(parsePurchaseQty(" 3 "), 3);
  assert.equal(parsePurchaseQty("0,125"), 0.125);
  for (const text of ["", "0", "0,0", "2,5,1", "1.000,5", "1,2345", "abc", "-2"]) {
    assert.equal(parsePurchaseQty(text), null, text);
  }
});

test("toUsageQty menghitung desimal tepat dan menolak satuan pecahan", () => {
  assert.equal(toUsageQty(2.5, 1000), 2500);
  assert.equal(toUsageQty(1.005, 1000), 1005);
  assert.equal(toUsageQty(2.3, 1000), 2300);
  assert.equal(toUsageQty(0.5, 24), 12);
  assert.equal(toUsageQty(0.5, 1), null);
  assert.equal(toUsageQty(0.3, 24), null);
});

test("purchaseUnitPrice: per satuan beli, barang timbangan per kg", () => {
  const kg = { purchaseUnit: "kg", usageUnit: "gram", conversionFactor: 1000 };
  assert.deepEqual(
    purchaseUnitPrice(kg, { totalCost: 87_500, usageQty: 2500 }),
    { price: 35_000, unit: "kg" },
  );
  const weighed = { purchaseUnit: "gram", usageUnit: "gram", conversionFactor: 1 };
  assert.deepEqual(
    purchaseUnitPrice(weighed, { totalCost: 18_000, usageQty: 450 }),
    { price: 40_000, unit: "kg" },
  );
});

test("rawMaterialPurchaseSchema menerima jumlah desimal", () => {
  assert.equal(
    rawMaterialPurchaseSchema.safeParse({
      items: [{ ...purchaseItem, purchaseQty: 2.5 }],
    }).success,
    true,
  );
});

test("splitUsageQty memilih satuan beli hanya bila nilainya tepat", () => {
  assert.deepEqual(splitUsageQty(2500, 1000), { qty: 2.5, inPurchaseUnit: true });
  assert.deepEqual(splitUsageQty(125, 250), { qty: 0.5, inPurchaseUnit: true });
  assert.deepEqual(splitUsageQty(0, 1000), { qty: 0, inPurchaseUnit: true });
  // 100 gram minyak tidak bisa ditulis tepat dalam liter (isi 950 gram).
  assert.deepEqual(splitUsageQty(100, 950), { qty: 100, inPurchaseUnit: false });
});
