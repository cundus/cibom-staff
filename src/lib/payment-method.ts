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
