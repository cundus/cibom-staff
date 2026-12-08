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
  "CONSUMABLE",
  "PACKAGING",
] as const;

export type RawMaterialCategory = (typeof RAW_MATERIAL_CATEGORIES)[number];

export const RAW_MATERIAL_CATEGORY_LABELS: Record<
  RawMaterialCategory,
  string
> = {
  MAIN: "Bahan Utama",
  CONSUMABLE: "Bahan Pendukung",
  PACKAGING: "Kemasan / Packaging",
};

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
  if (!Number.isFinite(factor) || factor <= 1 || qty <= 0) return usage;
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
  return `RET-${dateKey.replaceAll("-", "")}-${batchCodeSuffix(randomSuffix)}`;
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
