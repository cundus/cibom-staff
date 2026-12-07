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

/** Hitung nominal biaya admin / MDR dari total transaksi dan basis points. */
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

/** Arah perubahan metode yang bisa ditampilkan ke pengguna. */
export function paymentMethodDirection(
  original: "CASH" | "QRIS",
  current: "CASH" | "QRIS",
) {
  return `${PAYMENT_METHOD_LABELS[original]} → ${PAYMENT_METHOD_LABELS[current]}`;
}

/**
 * Arah koreksi terakhir. Karena perubahan selalu bergantian antar dua metode,
 * jumlah perubahan yang genap berarti metode sebelum koreksi terakhir adalah
 * kebalikan metode asli transaksi.
 */
export function lastPaymentMethodChangeDirection(
  original: "CASH" | "QRIS",
  current: "CASH" | "QRIS",
  changeCount = 1,
) {
  const from =
    changeCount % 2 === 0
      ? original === "CASH"
        ? "QRIS"
        : "CASH"
      : original;
  return paymentMethodDirection(from, current);
}
