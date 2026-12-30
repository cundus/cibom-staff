/**
 * Aturan batas nominal wajar dan deteksi pola anomali pengeluaran shift
 * (L16, AUDIT F01).
 */

/** Batas nominal wajar bawaan bila kategori tidak menentukan batas sendiri. */
export const DEFAULT_EXPENSE_LIMIT = 50_000;

/** Jumlah minimal pengeluaran tidak ditolak dalam 1 shift untuk ditandai berulang. */
export const REPEAT_EXPENSE_SHIFT_THRESHOLD = 3;

/** Jendela waktu menjelang tutup shift (menit) untuk mendeteksi pengeluaran mendadak. */
export const NEAR_CLOSE_WINDOW_MINUTES = 30;

/**
 * Pengeluaran mulai nominal ini harus dipastikan bila melebihi uang laci. Yang
 * kecil (beli es pagi sebelum ada penjualan) tidak ditanya agar tidak mengganggu.
 */
export const OVER_CASH_MIN_AMOUNT = 100_000;

/** Batas wajar efektif untuk kategori tertentu (`maxAmount` kategori atau bawaan). */
export function effectiveExpenseLimit(categoryMaxAmount: number | null | undefined) {
  return categoryMaxAmount && categoryMaxAmount > 0
    ? categoryMaxAmount
    : DEFAULT_EXPENSE_LIMIT;
}

/** Apakah pengeluaran dicatat dalam `NEAR_CLOSE_WINDOW_MINUTES` sebelum shift ditutup? */
export function isExpenseNearShiftClose(
  expenseCreatedAt: string | Date,
  shiftClosedAt: string | Date | null | undefined,
) {
  if (!shiftClosedAt) return false;
  const createdMs =
    typeof expenseCreatedAt === "string"
      ? new Date(expenseCreatedAt).getTime()
      : expenseCreatedAt.getTime();
  const closedMs =
    typeof shiftClosedAt === "string"
      ? new Date(shiftClosedAt).getTime()
      : shiftClosedAt.getTime();
  if (Number.isNaN(createdMs) || Number.isNaN(closedMs)) return false;
  const diffMs = closedMs - createdMs;
  return diffMs >= 0 && diffMs <= NEAR_CLOSE_WINDOW_MINUTES * 60_000;
}

export type ExpenseAnomalyFlag = "ABOVE_LIMIT" | "REPEATED" | "NEAR_CLOSE";

export function detectExpenseAnomalies(input: {
  isAboveLimit: boolean;
  shiftExpenseCount: number;
  createdAt: string | Date;
  shiftClosedAt?: string | Date | null;
}): ExpenseAnomalyFlag[] {
  const flags: ExpenseAnomalyFlag[] = [];
  if (input.isAboveLimit) flags.push("ABOVE_LIMIT");
  if (input.shiftExpenseCount >= REPEAT_EXPENSE_SHIFT_THRESHOLD) {
    flags.push("REPEATED");
  }
  if (isExpenseNearShiftClose(input.createdAt, input.shiftClosedAt)) {
    flags.push("NEAR_CLOSE");
  }
  return flags;
}
