/**
 * Helper pagination daftar transaksi di detail shift (H11).
 *
 * Dipisah dari query agar bisa diuji tanpa database dan agar batas halaman
 * selalu konsisten antara `getShiftDetail` dan halaman `/shifts/[id]`.
 */

/** Ukuran halaman bawaan daftar transaksi detail shift. */
export const DEFAULT_SHIFT_TX_PAGE_SIZE = 50;

/** Batas atas defensif agar query tidak pernah memuat ratusan ribu baris. */
export const MAX_SHIFT_TX_PAGE_SIZE = 200;

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Baca nomor halaman transaksi dari query string. Nilai tidak valid, nol,
 * atau negatif jatuh ke halaman `fallback` (bawaan 1).
 */
export function parseShiftTxPage(
  value: string | string[] | undefined,
  fallback = 1,
): number {
  const raw = first(value)?.trim();
  if (!raw || !/^\d{1,6}$/.test(raw)) return fallback;
  const parsed = Number(raw);
  return parsed > 0 ? parsed : fallback;
}

/** Normalisasi ukuran halaman ke bilangan bulat positif yang aman. */
export function normalizeShiftTxPageSize(
  value: number | undefined,
  fallback = DEFAULT_SHIFT_TX_PAGE_SIZE,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  const rounded = Math.trunc(value);
  if (rounded < 1) return fallback;
  return Math.min(rounded, MAX_SHIFT_TX_PAGE_SIZE);
}

export type ShiftTransactionPaging = {
  /** Halaman yang benar-benar dipakai, sudah dijepit ke rentang 1..totalPages. */
  txPage: number;
  txPageSize: number;
  txTotalPages: number;
  /** Siap dipakai di `.offset(txOffset)`. */
  txOffset: number;
  /** Nomor baris pertama pada halaman ini (0 bila tidak ada transaksi). */
  txFirst: number;
  /** Nomor baris terakhir pada halaman ini (0 bila tidak ada transaksi). */
  txLast: number;
};

/**
 * Hitung state pagination dari total transaksi. Halaman di luar rentang
 * dijepit ke halaman terakhir agar URL lama/tidak valid tetap menampilkan data.
 */
export function shiftTransactionPaging(
  total: number,
  page: number | undefined,
  pageSize?: number,
): ShiftTransactionPaging {
  const safePageSize = normalizeShiftTxPageSize(pageSize);
  const safeTotal = Number.isFinite(total)
    ? Math.max(0, Math.trunc(total))
    : 0;
  const txTotalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const requested = Number.isFinite(page) ? Math.trunc(page as number) : 1;
  const txPage = Math.min(Math.max(1, requested), txTotalPages);
  const txOffset = (txPage - 1) * safePageSize;

  return {
    txPage,
    txPageSize: safePageSize,
    txTotalPages,
    txOffset,
    txFirst: safeTotal === 0 ? 0 : txOffset + 1,
    txLast: safeTotal === 0 ? 0 : Math.min(txOffset + safePageSize, safeTotal),
  };
}
