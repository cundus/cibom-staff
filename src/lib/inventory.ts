/**
 * Helper murni inventori dapur (Fase 2). Tanpa akses DB / Next.js agar aman
 * dipakai dari Server Component, Client Component, service, maupun unit test.
 *
 * Konvensi biaya: `avgUnitCostCents` dan `unitCostCents` disimpan dalam sen
 * rupiah (`100 = Rp 1`). Ini menjaga presisi biaya seperti Rp 12,50/gram
 * menjadi `1250` tanpa pembulatan float.
 */
import { formatNumber } from "@/lib/format";

export const RAW_MATERIAL_CATEGORIES = [
  "MAIN",
  "SEASONING",
  "OIL",
  "PACKAGING",
  "CONSUMABLE",
] as const;

export type RawMaterialCategory = (typeof RAW_MATERIAL_CATEGORIES)[number];

export const RAW_MATERIAL_CATEGORY_LABELS: Record<
  RawMaterialCategory,
  string
> = {
  MAIN: "Bahan Produksi",
  SEASONING: "Bumbu",
  OIL: "Minyak",
  PACKAGING: "Kemasan",
  CONSUMABLE: "Pendukung Lainnya",
};

/** Bagian yang boleh mengambil barang. Terpisah dari kategori barang. */
export const RAW_MATERIAL_USED_IN = ["KITCHEN", "OUTLET", "BOTH"] as const;

export type RawMaterialUsedIn = (typeof RAW_MATERIAL_USED_IN)[number];

export const RAW_MATERIAL_USED_IN_LABELS: Record<RawMaterialUsedIn, string> = {
  KITCHEN: "Dapur",
  OUTLET: "Outlet",
  BOTH: "Dapur & outlet",
};

/** Satuan beli yang isinya pasti, sehingga petugas tidak perlu mengisinya. */
const STANDARD_UNIT_CONTENT: Record<string, { usageUnit: string; factor: number }> = {
  kg: { usageUnit: "gram", factor: 1000 },
  liter: { usageUnit: "ml", factor: 1000 },
};

export function standardUnitContent(purchaseUnit: string) {
  return STANDARD_UNIT_CONTENT[purchaseUnit] ?? null;
}

/**
 * Barang yang isi per ikat/bungkusnya tidak tetap (mis. bawang daun) dicatat
 * langsung dalam gram hasil timbangan: satuan beli = satuan hitung, isi 1.
 */
export const WEIGHED_UNITS = {
  purchaseUnit: "gram",
  usageUnit: "gram",
  conversionFactor: 1,
} as const;

export function isWeighedOnPurchase(input: {
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number | null;
}): boolean {
  return (
    input.purchaseUnit === WEIGHED_UNITS.purchaseUnit &&
    input.usageUnit === WEIGHED_UNITS.usageUnit &&
    input.conversionFactor === WEIGHED_UNITS.conversionFactor
  );
}

/**
 * Baca jumlah beli yang diketik petugas. Koma dan titik sama-sama dianggap
 * pemisah desimal (`2,5` dan `2.5`), maksimal 3 angka di belakangnya.
 */
export function parsePurchaseQty(text: string): number | null {
  const value = text.trim().replace(",", ".");
  if (!/^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(value)) return null;
  const qty = Number(value);
  return Number.isFinite(qty) && qty > 0 ? qty : null;
}

/**
 * Jumlah beli menjadi satuan hitung. Stok disimpan bulat, jadi `null` bila
 * hasilnya pecahan (mis. 0,5 tabung) supaya tidak dibulatkan diam-diam.
 */
export function toUsageQty(
  purchaseQty: number,
  conversionFactor: number,
): number | null {
  const exact = purchaseQty * conversionFactor;
  const rounded = Math.round(exact);
  if (!Number.isFinite(exact) || rounded < 1) return null;
  return Math.abs(exact - rounded) < 1e-6 ? rounded : null;
}

/**
 * Pilih satuan yang enak dibaca untuk jumlah satuan hitung: satuan beli (mis.
 * 2,5 kg) bila pas dalam 3 angka di belakang koma, selain itu satuan hitung.
 */
export function splitUsageQty(
  usageQty: number,
  conversionFactor: number,
): { qty: number; inPurchaseUnit: boolean } {
  const qty = Math.round((usageQty / conversionFactor) * 1000) / 1000;
  // Stok gudang bisa minus, jadi kecocokan satuan dicek tanpa tandanya.
  return usageQty === 0 ||
    toUsageQty(Math.abs(qty), conversionFactor) === Math.abs(usageQty)
    ? { qty, inPurchaseUnit: true }
    : { qty: usageQty, inPurchaseUnit: false };
}

/** Harga satu satuan beli. Barang timbangan ditampilkan per kg agar mudah dibaca. */
export function purchaseUnitPrice(
  material: {
    purchaseUnit: string;
    usageUnit: string;
    conversionFactor: number;
  },
  last: { totalCost: number; usageQty: number },
): { price: number; unit: string } {
  const weighed = isWeighedOnPurchase(material);
  const factor = weighed ? 1000 : material.conversionFactor;
  return {
    price: Math.round((last.totalCost * factor) / last.usageQty),
    unit: weighed ? "kg" : material.purchaseUnit,
  };
}

/** Kenaikan harga dibanding acuan; `null` bila tidak naik atau di bawah 1%. */
export function purchasePriceRise(
  material: Parameters<typeof purchaseUnitPrice>[0],
  current: { totalCost: number; usageQty: number },
  reference: { totalCost: number; usageQty: number },
): { amount: number; percent: number; unit: string } | null {
  const now = purchaseUnitPrice(material, current);
  const before = purchaseUnitPrice(material, reference);
  if (before.price <= 0) return null;
  const amount = now.price - before.price;
  const ratio = (amount / before.price) * 100;
  return ratio >= 1
    ? { amount, percent: Math.round(ratio), unit: now.unit }
    : null;
}

/**
 * Data barang lengkap bila satuan beli, satuan hitung, dan isinya diketahui.
 * Tanpa ketiganya, stok dan harga per satuan tidak bisa dihitung dengan benar.
 */
export function isRawMaterialComplete(input: {
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number | null;
}): boolean {
  return (
    input.purchaseUnit.trim() !== "" &&
    input.usageUnit.trim() !== "" &&
    input.conversionFactor !== null &&
    input.conversionFactor > 0
  );
}

type OutletUnitInput = {
  category: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
};

/**
 * Satuan kirim ke gerobak: bumbu dan barang timbangan per 100 gram, barang lain
 * per satuan beli (liter, pak, tabung). `factor` = isi dalam satuan hitung.
 */
export function outletUnit(material: OutletUnitInput): {
  label: string;
  factor: number;
} {
  const perHundredGram =
    material.usageUnit === "gram" &&
    (material.category === "SEASONING" || isWeighedOnPurchase(material));
  return perHundredGram
    ? { label: "× 100 gram", factor: 100 }
    : { label: material.purchaseUnit, factor: material.conversionFactor };
}

/** Jumlah kiriman gerobak yang mudah dibaca, mis. `300 gram` atau `2 pak`. */
export function formatOutletQty(
  usageQty: number,
  material: OutletUnitInput,
): string {
  const { label, factor } = outletUnit(material);
  const { qty, inPurchaseUnit } = splitUsageQty(usageQty, factor);
  return label.startsWith("×") || !inPurchaseUnit
    ? `${formatNumber(usageQty)} ${material.usageUnit}`
    : `${formatDecimal(qty)} ${label}`;
}

/** Baca jumlah yang diketik dalam satuan kirim; 0 diterima, `null` bila salah. */
export function parseOutletQty(text: string, factor: number): number | null {
  if (/^0+([.,]0*)?$/.test(text.trim())) return 0;
  const qty = parsePurchaseQty(text);
  return qty === null ? null : toUsageQty(qty, factor);
}

/**
 * Isi awal kolom jumlah dalam satuan kirim, mis. 250 gram → `2,5`. Sisa yang
 * tidak pas ditulis (mis. 100 dari 448 pcs) dibulatkan ke bawah.
 */
export function outletQtyText(usageQty: number, factor: number): string {
  const { qty, inPurchaseUnit } = splitUsageQty(usageQty, factor);
  return inPurchaseUnit
    ? String(qty).replace(".", ",")
    : String(Math.floor(usageQty / factor));
}

/** Semua tipe mutasi stok bahan baku (P07 — kartu stok). */
export const RAW_MATERIAL_MOVEMENT_TYPES = [
  "PURCHASE",
  "PURCHASE_VOID",
  "PRODUCTION_USE",
  "PRODUCTION_VOID",
  "ADJUSTMENT",
  "TRANSFER",
  "TRANSFER_VOID",
  "OUTLET_SEND",
  "OUTLET_VOID",
] as const;

export type RawMaterialMovementType =
  (typeof RAW_MATERIAL_MOVEMENT_TYPES)[number];

export const MOVEMENT_TYPE_LABELS: Record<RawMaterialMovementType, string> = {
  PURCHASE: "Belanja masuk",
  PURCHASE_VOID: "Batal belanja",
  PRODUCTION_USE: "Pakai produksi",
  PRODUCTION_VOID: "Batal produksi",
  ADJUSTMENT: "Stock opname",
  TRANSFER: "Gudang ke dapur",
  TRANSFER_VOID: "Batal kirim ke dapur",
  OUTLET_SEND: "Gudang ke gerobak",
  OUTLET_VOID: "Kembali dari gerobak",
};

/** Tempat stok barang disimpan. */
export const STOCK_LOCATIONS = ["WAREHOUSE", "KITCHEN"] as const;

export type StockLocation = (typeof STOCK_LOCATIONS)[number];

export const STOCK_LOCATION_LABELS: Record<StockLocation, string> = {
  WAREHOUSE: "Gudang",
  KITCHEN: "Dapur",
};

/** Label tipe mutasi yang ramah dibaca; nilai tak dikenal dikembalikan apa adanya. */
export function movementTypeLabel(type: string): string {
  return (
    MOVEMENT_TYPE_LABELS[type as RawMaterialMovementType] ?? type
  );
}

/** Label kategori yang ramah dibaca; nilai tak dikenal dikembalikan apa adanya. */
export function rawMaterialCategoryLabel(category: string): string {
  return (
    RAW_MATERIAL_CATEGORY_LABELS[category as RawMaterialCategory] ?? category
  );
}

/** Format sen rupiah per satuan pakai, mis. `1250` → `Rp 12,50`. */
export function formatUnitCostCents(cents: number | null | undefined): string {
  const value = Number(cents ?? 0);
  const safe = Number.isFinite(value) ? Math.round(value) : 0;
  const sign = safe < 0 ? "-" : "";
  const absolute = Math.abs(safe);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  if (fraction === 0) return `${sign}Rp ${formatNumber(whole)}`;
  return `${sign}Rp ${formatNumber(whole)},${String(fraction).padStart(2, "0")}`;
}

/** Angka desimal singkat ala Indonesia, mis. `2.5` → `2,5`, `3` → `3`. */
function formatDecimal(value: number, maximumFractionDigits = 3) {
  return new Intl.NumberFormat("id-ID", {
    maximumFractionDigits,
  }).format(value);
}

/**
 * Tampilkan stok dalam satuan pakai + estimasi satuan beli.
 * Contoh: `2.500 gram (2,5 kg)` untuk conversionFactor `1000`.
 */
export function formatStockQty(
  stockQty: number | null | undefined,
  conversionFactor: number | null | undefined,
  usageUnit: string,
  purchaseUnit: string,
): string {
  const qty = Number(stockQty ?? 0);
  const factor = Number(conversionFactor ?? 1);
  const usage = `${formatNumber(qty)} ${usageUnit}`;
  if (!Number.isFinite(factor) || factor <= 1 || qty === 0) return usage;
  return `${usage} (${formatDecimal(qty / factor)} ${purchaseUnit})`;
}

/** Stok dianggap menipis bila sudah menyentuh atau di bawah batas minimum. */
export function isLowStock(
  stockQty: number | null | undefined,
  minStockQty: number | null | undefined,
): boolean {
  return Number(stockQty ?? 0) <= Number(minStockQty ?? 0);
}

/** Nilai persediaan (sen rupiah) dari stok saat ini × biaya rata-rata. */
export function inventoryValueCents(
  stockQty: number | null | undefined,
  avgUnitCostCents: number | null | undefined,
): number {
  return Math.max(0, Math.round(Number(stockQty ?? 0))) *
    Math.max(0, Math.round(Number(avgUnitCostCents ?? 0)));
}

/**
 * Moving Average Cost setelah barang masuk (belanja bahan).
 * `incomingTotalCostCents` adalah total biaya item dalam sen rupiah.
 *
 * Rumus: `(stokLama × biayaLama + totalMasuk) / (stokLama + qtyMasuk)`.
 * Bila stok lama kosong, hasilnya rata-rata barang masuk. Bila qty masuk
 * tidak positif, biaya lama dipertahankan.
 */
export function computeMovingAverageCostCents(
  currentStockQty: number,
  currentAvgUnitCostCents: number,
  incomingQty: number,
  incomingTotalCostCents: number,
): number {
  const currentQty = Math.max(0, Math.round(Number(currentStockQty) || 0));
  const currentCost = Math.max(
    0,
    Math.round(Number(currentAvgUnitCostCents) || 0),
  );
  const incoming = Math.max(0, Math.round(Number(incomingQty) || 0));
  const incomingCost = Math.max(
    0,
    Math.round(Number(incomingTotalCostCents) || 0),
  );

  if (incoming <= 0) return currentCost;

  const totalQty = currentQty + incoming;
  if (totalQty <= 0) return 0;

  return Math.round((currentQty * currentCost + incomingCost) / totalQty);
}

/** Kejadian yang membentuk harga rata-rata, urut dari yang paling lama. */
export type CostHistoryEvent =
  | { kind: "PURCHASE"; purchaseId: string; qty: number; totalCostCents: number }
  | { kind: "PRICE_SET"; avgUnitCostCents: number }
  | { kind: "STOCK"; qtyDelta: number };

/**
 * Hitung ulang harga rata-rata dari riwayat. Nota di `excludedPurchaseIds`
 * dianggap tidak pernah ada, sedangkan harga yang diatur manual tetap berlaku.
 */
export function replayAverageCostCents(
  start: { stockQty: number; avgUnitCostCents: number },
  events: CostHistoryEvent[],
  excludedPurchaseIds: ReadonlySet<string>,
): number {
  let qty = start.stockQty;
  let avg = start.avgUnitCostCents;
  for (const event of events) {
    if (event.kind === "PRICE_SET") {
      avg = event.avgUnitCostCents;
    } else if (event.kind === "STOCK") {
      qty += event.qtyDelta;
    } else if (!excludedPurchaseIds.has(event.purchaseId)) {
      avg = computeMovingAverageCostCents(
        qty,
        avg,
        event.qty,
        event.totalCostCents,
      );
      qty += event.qty;
    }
  }
  return avg;
}

export type RecipeCostItem = {
  /** Kebutuhan bahan dalam satuan pakai untuk 1 batch. */
  qtyRequired: number;
  /** Biaya rata-rata per satuan pakai dalam sen rupiah. */
  avgUnitCostCents: number;
};

export type RecipeCostSummary = {
  totalBatchCostCents: number;
  totalBatchCostRupiah: number;
  unitHppCents: number;
  unitHppRupiah: number;
};

/**
 * Estimasi biaya resep: total biaya 1 batch dan HPP per unit layak jual.
 * Semua biaya dihitung dalam sen lalu dibulatkan ke rupiah penuh agar nilai
 * `products.hpp` (integer rupiah) konsisten dengan laporan keuangan.
 */
export function computeRecipeCostSummary(
  items: readonly RecipeCostItem[],
  batchYield: number,
): RecipeCostSummary {
  const totalBatchCostCents = Math.round(
    items.reduce((total, item) => {
      const qty = Math.max(0, Math.round(Number(item.qtyRequired) || 0));
      const cost = Math.max(0, Number(item.avgUnitCostCents) || 0);
      return total + qty * cost;
    }, 0),
  );

  const safeYield = Math.max(1, Math.round(Number(batchYield) || 1));
  const unitHppCents = Math.round(totalBatchCostCents / safeYield);

  return {
    totalBatchCostCents,
    totalBatchCostRupiah: Math.round(totalBatchCostCents / 100),
    unitHppCents,
    unitHppRupiah: Math.round(unitHppCents / 100),
  };
}

export type RecipeScaleItem = {
  rawMaterialId: string;
  /** Kebutuhan bahan untuk 1 batch resep (satuan pakai). */
  qtyRequired: number;
};

/**
 * Saran pemakaian bahan proporsional untuk target produksi tertentu.
 * Rasio = `targetQty / batchYield`; hasil dibulatkan ke atas dan minimal 1
 * satuan pakai agar bahan tidak pernah tersimpan 0.
 *
 * Contoh: resep 1 batch (yield 50) butuh 1.000 gram, target 25 pcs →
 * `ceil(25 / 50 × 1.000) = 500 gram`.
 */
export function scaleRecipeItemsForQty(
  items: readonly RecipeScaleItem[],
  batchYield: number,
  targetQty: number,
): RecipeScaleItem[] {
  const safeYield = Math.max(1, Math.round(Number(batchYield) || 1));
  const target = Math.max(0, Number(targetQty) || 0);
  if (target <= 0) return [];

  const ratio = target / safeYield;
  return items.map((item) => ({
    rawMaterialId: item.rawMaterialId,
    qtyRequired: Math.max(
      1,
      Math.ceil(ratio * Math.max(0, Number(item.qtyRequired) || 0)),
    ),
  }));
}

/**
 * Moving Average HPP produk jadi (rupiah integer) setelah batch baru masuk.
 *
 * Rumus: `(stokJadiLama × hppLama + totalBiayaBatch) / (stokJadiLama + qtyBatch)`.
 * Aman saat stok jadi awal 0 (HPP mengikuti biaya batch baru) dan saat qty
 * batch tidak positif (HPP lama dipertahankan).
 */
export function computeProductMovingAverageHpp(
  existingQty: number,
  existingHpp: number,
  addedQty: number,
  addedTotalCost: number,
): number {
  const qty = Math.max(0, Math.round(Number(existingQty) || 0));
  const hpp = Math.max(0, Math.round(Number(existingHpp) || 0));
  const added = Math.max(0, Math.round(Number(addedQty) || 0));
  const addedCost = Math.max(0, Math.round(Number(addedTotalCost) || 0));

  const totalQty = qty + added;
  if (totalQty <= 0 || added <= 0) return hpp;

  return Math.round((qty * hpp + addedCost) / totalQty);
}

/** Suffix 6 karakter hex untuk kode batch; deterministik bila diisi manual. */
function batchCodeSuffix(randomSuffix?: string) {
  return (randomSuffix ?? crypto.randomUUID().replaceAll("-", ""))
    .toUpperCase()
    .slice(0, 6)
    .padEnd(6, "0");
}

/**
 * Kode batch unik `PRD-YYYYMMDD-XXXXXX`. `randomSuffix` bisa diisi pada unit
 * test; secara default memakai 6 karakter hex acak dari UUID.
 */
export function generateBatchCode(
  dateKey: string,
  randomSuffix?: string,
): string {
  return `PRD-${dateKey.replaceAll("-", "")}-${batchCodeSuffix(randomSuffix)}`;
}

/** Kode batch retur sisa layak jual `RET-YYYYMMDD-XXXXXX` (P06). */
export function generateReturnBatchCode(
  dateKey: string,
  randomSuffix?: string,
): string {
  return `${RETURN_BATCH_PREFIX}${dateKey.replaceAll("-", "")}-${batchCodeSuffix(randomSuffix)}`;
}

/**
 * Asal stok produk jadi: hasil produksi dapur atau retur sisa layak jual dari
 * cabang. Keduanya disimpan di `production_batches`, dibedakan oleh awalan kode.
 */
export const STOCK_SOURCES = ["PRODUCTION", "RETURN"] as const;

export type StockSource = (typeof STOCK_SOURCES)[number];

/** Awalan kode batch retur; lihat `generateReturnBatchCode`. */
export const RETURN_BATCH_PREFIX = "RET-";

/** Nama cabang asal dari catatan batch retur, atau `null` bila tidak dikenali. */
export function returnBranchName(note: string | null | undefined) {
  const match = /^\[RETUR-SHIFT:[^\]]+\] Retur sisa layak jual dari cabang (.+)$/.exec(
    note?.trim() ?? "",
  );
  return match?.[1] ?? null;
}

export type FifoBatchInput = {
  id: string;
  qtyRemaining: number;
};

export type FifoDeduction = {
  batchId: string;
  qty: number;
};

export type FifoPlan = {
  deductions: FifoDeduction[];
  /** Batch pertama yang terpotong (asal barang untuk jejak distribusi). */
  primaryBatchId: string | null;
  totalDeducted: number;
  /** Kekurangan stok dapur; non-blocking untuk operasional outlet. */
  shortfall: number;
};

/**
 * Rencanakan pemotongan stok dapur FIFO dari batch tertua ke termuda.
 *
 * Urutan array `batches` dianggap sudah FIFO (service mengurutkan
 * `productionDate ASC, createdAt ASC`). Batch dengan sisa 0 dilewati. Bila
 * stok tidak cukup, `shortfall` diisi selisihnya agar pemanggil tetap boleh
 * melanjutkan alokasi (non-blocking).
 */
export function planFifoDeduction(
  batches: readonly FifoBatchInput[],
  requestedQty: number,
): FifoPlan {
  const requested = Math.max(0, Math.round(Number(requestedQty) || 0));
  const deductions: FifoDeduction[] = [];
  let remaining = requested;

  if (requested > 0) {
    for (const batch of batches) {
      if (remaining <= 0) break;
      const available = Math.max(
        0,
        Math.round(Number(batch.qtyRemaining) || 0),
      );
      if (available <= 0) continue;
      const qty = Math.min(available, remaining);
      deductions.push({ batchId: batch.id, qty });
      remaining -= qty;
    }
  }

  const totalDeducted = deductions.reduce(
    (total, deduction) => total + deduction.qty,
    0,
  );

  return {
    deductions,
    primaryBatchId: deductions[0]?.batchId ?? null,
    totalDeducted,
    shortfall: Math.max(0, requested - totalDeducted),
  };
}

/** Ubah input rupiah desimal (`"12,5"`, `"12.5"`, `12`) menjadi sen. */
export function parseRupiahToCents(value: string | number): number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.max(0, Math.round(value * 100)) : 0;
  }
  const trimmed = value.trim();
  if (!trimmed) return 0;
  // Koma selalu desimal ala Indonesia. Titik diperlakukan sebagai pemisah
  // ribuan, kecuali bentuk desimal pendek seperti "12.5".
  const raw = trimmed.includes(",")
    ? trimmed.replace(/\./g, "").replace(",", ".")
    : /^\d+\.\d{1,2}$/.test(trimmed)
      ? trimmed
      : trimmed.replace(/\./g, "");
  if (!raw) return 0;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed * 100)) : 0;
}

/**
 * Kata kunci kategori pengeluaran shift yang dianggap bahan pendukung/kemasan
 * (P07). Pencocokan case-insensitive memakai `includes`, jadi "Plastik Pack",
 * "Gas Elpiji", dan "Bumbu Kering" ikut terdeteksi otomatis.
 */
export const CONSUMABLE_EXPENSE_CATEGORY_KEYWORDS = [
  "minyak",
  "bumbu",
  "plastik",
  "kemasan",
  "packaging",
  "gas",
  "tusuk",
  "box",
  "cup",
  "pendukung",
  "bahan",
] as const;

/**
 * Apakah nama kategori pengeluaran shift termasuk bahan pendukung/kemasan.
 * Dipakai laporan consumables agar owner bisa melihat kategori apa saja yang
 * dihitung otomatis tanpa mengubah master kategori.
 */
export function isConsumableExpenseCategoryName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return false;
  return CONSUMABLE_EXPENSE_CATEGORY_KEYWORDS.some((keyword) =>
    normalized.includes(keyword),
  );
}

/** Satu baris bahan mentah untuk perhitungan benchmark consumables. */
export type ConsumablesBenchmarkInput = {
  branchId: string;
  branchName: string;
  businessUnitName: string;
  itemsSold: number;
  /** Total pengeluaran shift kategori consumable (rupiah). */
  shiftConsumableCost: number;
};

export type ConsumablesBenchmarkRow = ConsumablesBenchmarkInput & {
  /** Biaya consumables per pcs terjual (rupiah, dibulatkan). */
  costPerItem: number;
  /** Selisih persentase terhadap rata-rata tertimbang; 0 bila rata-rata 0. */
  variancePct: number;
  /** Biaya per pcs melewati 130% rata-rata seluruh cabang. */
  isAboveBenchmark: boolean;
};

export type ConsumablesBenchmark = {
  /** Cabang diurutkan dari biaya per pcs tertinggi. */
  rows: ConsumablesBenchmarkRow[];
  totalItemsSold: number;
  totalShiftConsumableCost: number;
  /** Rata-rata tertimbang biaya consumables per pcs seluruh cabang. */
  overallAvgCostPerItem: number;
  aboveBenchmarkCount: number;
};

/**
 * Benchmark biaya consumables per pcs antar cabang (P07).
 *
 * Pendekatan *data-driven*: biaya per pcs tiap cabang dihitung dari
 * pengeluaran shift kategori pendukung dibagi pcs terjual. Rata-rata keseluruhan
 * memakai bobot pcs terjual (bukan rata-rata sederhana antar cabang) agar
 * cabang besar tidak kalah pengaruh. Cabang dengan biaya > 130% rata-rata
 * ditandai `isAboveBenchmark` sebagai sinyal pemborosan/kebocoran.
 *
 * Cabang tanpa penjualan (`itemsSold <= 0`) selalu `costPerItem = 0` dan tidak
 * pernah ditandai, sehingga laporan tidak menghasilkan `NaN`/`Infinity`.
 */
export function computeConsumablesBenchmark(
  rows: readonly ConsumablesBenchmarkInput[],
): ConsumablesBenchmark {
  const normalized = rows.map((row) => ({
    branchId: row.branchId,
    branchName: row.branchName,
    businessUnitName: row.businessUnitName,
    itemsSold: Math.max(0, Math.round(Number(row.itemsSold) || 0)),
    shiftConsumableCost: Math.max(
      0,
      Math.round(Number(row.shiftConsumableCost) || 0),
    ),
  }));

  const totalItemsSold = normalized.reduce(
    (total, row) => total + row.itemsSold,
    0,
  );
  const totalShiftConsumableCost = normalized.reduce(
    (total, row) => total + row.shiftConsumableCost,
    0,
  );
  const overallAvgCostPerItem =
    totalItemsSold > 0
      ? Math.round(totalShiftConsumableCost / totalItemsSold)
      : 0;
  const aboveThreshold = Math.round(overallAvgCostPerItem * 1.3);

  const computed = normalized.map((row): ConsumablesBenchmarkRow => {
    const costPerItem =
      row.itemsSold > 0
        ? Math.round(row.shiftConsumableCost / row.itemsSold)
        : 0;
    const isAboveBenchmark =
      overallAvgCostPerItem > 0 &&
      row.itemsSold > 0 &&
      costPerItem > aboveThreshold;
    const variancePct =
      overallAvgCostPerItem > 0
        ? Math.round(
            ((costPerItem - overallAvgCostPerItem) / overallAvgCostPerItem) *
              100,
          )
        : 0;
    return { ...row, costPerItem, variancePct, isAboveBenchmark };
  });

  computed.sort(
    (a, b) =>
      b.costPerItem - a.costPerItem ||
      a.branchName.localeCompare(b.branchName, "id"),
  );

  return {
    rows: computed,
    totalItemsSold,
    totalShiftConsumableCost,
    overallAvgCostPerItem,
    aboveBenchmarkCount: computed.filter((row) => row.isAboveBenchmark).length,
  };
}
