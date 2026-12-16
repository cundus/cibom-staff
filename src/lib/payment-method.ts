/**
 * Aturan koreksi metode pembayaran mandiri (H06). Modul murni agar aman
 * diimpor dari service (server), komponen UI, maupun test.
 */

/** Batas waktu staff boleh mengoreksi metode bayar transaksi. */
export const PAYMENT_CORRECTION_WINDOW_MINUTES = 15;

/** Jumlah transaksi CASH → QRIS dalam satu shift yang dianggap anomali. */
export const CASH_TO_QRIS_ANOMALY_THRESHOLD = 3;

export const PAYMENT_METHOD_LABELS = {
  CASH: "Tunai",
  QRIS: "QRIS",
} as const;

/**
 * Cara bayar dari sudut pandang pengguna. `SPLIT` (bayar campur) disimpan
 * sebagai `QRIS` dengan `splitCashAmount > 0`.
 */
export type PaymentKind = "CASH" | "QRIS" | "SPLIT";

export const PAYMENT_KIND_LABELS: Record<PaymentKind, string> = {
  CASH: "Tunai",
  QRIS: "QRIS",
  SPLIT: "Campur",
};

type PaymentParts = {
  paymentMethod: "CASH" | "QRIS";
  total: number;
  splitCashAmount: number;
};

export function paymentKind(
  payment: Pick<PaymentParts, "paymentMethod" | "splitCashAmount">,
): PaymentKind {
  if (payment.paymentMethod === "CASH") return "CASH";
  return payment.splitCashAmount > 0 ? "SPLIT" : "QRIS";
}

/** Bagian transaksi yang masuk laci. Padanan SQL: `cashPortion`. */
export function cashPartOf(payment: PaymentParts) {
  return payment.paymentMethod === "CASH"
    ? payment.total
    : payment.splitCashAmount;
}

/** Bagian transaksi yang masuk rekening. Padanan SQL: `nonCashPortion`. */
export function nonCashPartOf(payment: PaymentParts) {
  return payment.total - cashPartOf(payment);
}

export const PAYMENT_METHOD_KIND_LABELS = {
  CASH: "Tunai",
  NON_CASH: "Non-tunai",
} as const;

/** Konversi persen desimal (mis. 0.7 atau 20) ke basis points (70 atau 2000). */
export function percentToBps(percent: number): number {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.min(10_000, Math.round(percent * 100));
}

/** Konversi basis points (mis. 70) ke persen (0.7). */
export function bpsToPercent(bps: number): number {
  if (!Number.isFinite(bps) || bps <= 0) return 0;
  return Math.round(bps) / 100;
}

/** Hitung nominal biaya admin / MDR dari bagian non-tunai dan basis points. */
export function calculatePaymentFee(total: number, feePercentBps: number): number {
  if (!Number.isFinite(total) || total <= 0) return 0;
  if (!Number.isFinite(feePercentBps) || feePercentBps <= 0) return 0;
  return Math.round((total * Math.min(10_000, feePercentBps)) / 10_000);
}

/** Format basis points ke tampilan persen Indonesia, mis. 70 -> "0,7%", 2000 -> "20%". */
export function formatFeePercent(bps: number): string {
  const pct = bpsToPercent(bps);
  if (pct <= 0) return "0%";
  const formatted = Number.isInteger(pct)
    ? String(pct)
    : pct.toFixed(2).replace(/0+$/, "").replace(/\.$/, "").replace(".", ",");
  return `${formatted}%`;
}

/** Apakah transaksi masih boleh dikoreksi berdasarkan waktu pembuatannya. */
export function isPaymentCorrectionWindowOpen(
  createdAt: Date | string,
  now: number = Date.now(),
) {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return false;
  return now - created <= PAYMENT_CORRECTION_WINDOW_MINUTES * 60 * 1000;
}

/** Arah perubahan cara bayar yang bisa ditampilkan ke pengguna. */
export function paymentMethodDirection(from: PaymentKind, to: PaymentKind) {
  if (from === "SPLIT" && to === "SPLIT") return "Pembagian campur diubah";
  return `${PAYMENT_KIND_LABELS[from]} → ${PAYMENT_KIND_LABELS[to]}`;
}

/**
 * Arah koreksi terakhir. Data lama belum menyimpan `changedFrom`; saat itu
 * perubahan selalu bergantian antar dua metode, jadi jumlah perubahan yang
 * genap berarti metode sebelumnya adalah kebalikan metode asli.
 */
export function lastPaymentMethodChangeDirection({
  original,
  current,
  changedFrom,
  changeCount = 1,
}: {
  original: "CASH" | "QRIS";
  current: PaymentKind;
  changedFrom?: PaymentKind | null;
  changeCount?: number;
}) {
  const opposite = original === "CASH" ? "QRIS" : "CASH";
  const from = changedFrom ?? (changeCount % 2 === 0 ? opposite : original);
  return paymentMethodDirection(from, current);
}
