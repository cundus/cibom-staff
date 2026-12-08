// Unit test Fase 2 — inventori dapur (P02). Tanpa DB:
// node --import tsx --test tests/inventory.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import {
  RAW_MATERIAL_CATEGORY_LABELS,
  computeMovingAverageCostCents,
  formatStockQty,
  formatUnitCostCents,
  inventoryValueCents,
  isLowStock,
  parseRupiahToCents,
  rawMaterialCategoryLabel,
} from "../src/lib/inventory";
import {
  rawMaterialAdjustSchema,
  rawMaterialSchema,
  rawMaterialUpdateSchema,
} from "../src/lib/validation";
import { hasPermission } from "../src/lib/permissions";

const JASUKE_ID = "22222222-2222-4222-8222-222222222222";

test("label kategori bahan baku ramah dibaca", () => {
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.MAIN, "Bahan Utama");
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.CONSUMABLE, "Bahan Pendukung");
  assert.equal(RAW_MATERIAL_CATEGORY_LABELS.PACKAGING, "Kemasan / Packaging");
  assert.equal(rawMaterialCategoryLabel("MAIN"), "Bahan Utama");
  assert.equal(rawMaterialCategoryLabel("UNKNOWN"), "UNKNOWN");
});

test("rawMaterialSchema: default aman & validasi satuan/konversi", () => {
  const minimal = rawMaterialSchema.safeParse({
    name: "Minyak Goreng",
    purchaseUnit: "jerigen",
    usageUnit: "ml",
  });
  assert.equal(minimal.success, true);
  if (minimal.success) {
    assert.equal(minimal.data.category, "MAIN");
    assert.equal(minimal.data.conversionFactor, 1);
    assert.equal(minimal.data.minStockQty, 0);
    assert.equal(minimal.data.avgUnitCostCents, 0);
    assert.equal(minimal.data.businessUnitId, undefined);
  }

  const complete = rawMaterialSchema.safeParse({
    name: "Tepung Bumbu",
    category: "CONSUMABLE",
    purchaseUnit: "kg",
    usageUnit: "gram",
    conversionFactor: 1000,
    minStockQty: 2500,
    avgUnitCostCents: 1250,
    businessUnitId: JASUKE_ID,
  });
  assert.equal(complete.success, true);
  if (complete.success) {
    assert.equal(complete.data.category, "CONSUMABLE");
    assert.equal(complete.data.conversionFactor, 1000);
    assert.equal(complete.data.avgUnitCostCents, 1250);
    assert.equal(complete.data.businessUnitId, JASUKE_ID);
  }

  const shared = rawMaterialSchema.safeParse({
    name: "Plastik Pack",
    category: "PACKAGING",
    purchaseUnit: "pack",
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
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, minStockQty: -1 }).success,
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, avgUnitCostCents: -1 }).success,
    false,
  );
  assert.equal(
    rawMaterialSchema.safeParse({ ...base, purchaseUnit: "" }).success,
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
    minStockQty: 0,
    avgUnitCostCents: 0,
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
