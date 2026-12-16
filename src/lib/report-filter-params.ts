/**
 * Parser filter laporan dari query string — murni tanpa akses database.
 *
 * Dipisah dari `src/services/reports.ts` agar bisa diuji unit tanpa
 * `DATABASE_URL`, sementara halaman/service tetap mengimpor dari modul yang
 * sama seperti sebelumnya (lihat re-export di service).
 */
import { isUuid } from "./validation";
import type {
  PaymentMethod,
  ReportExpenseListFilter,
  ReportShiftListFilter,
  ReportTransactionListFilter,
} from "@/queries/reports";

/** Nilai `status` di query string laporan pengeluaran. */
export const EXPENSE_STATUS_PARAMS = {
  menunggu: "PENDING",
  disetujui: "APPROVED",
  ditolak: "REJECTED",
  dibatalkan: "CANCELLED",
} as const;
export type ExpenseStatusParam = keyof typeof EXPENSE_STATUS_PARAMS;

/**
 * Baca filter laporan pengeluaran dari query string: `status` (lihat
 * {@link EXPENSE_STATUS_PARAMS}) dan `kategori` (id kategori, atau `tanpa`).
 */
export function parseExpenseListFilter(raw: {
  status?: string | null;
  kategori?: string | null;
  anomali?: string | null;
}): ReportExpenseListFilter & {
  statusParam?: ExpenseStatusParam;
  categoryParam?: string;
  flaggedParam?: "1";
} {
  const statusParam =
    raw.status && raw.status in EXPENSE_STATUS_PARAMS
      ? (raw.status as ExpenseStatusParam)
      : undefined;
  const categoryParam =
    raw.kategori === "tanpa" || isUuid(raw.kategori) ? raw.kategori : undefined;
  const flaggedOnly = raw.anomali === "1";
  return {
    statusParam,
    status: statusParam ? EXPENSE_STATUS_PARAMS[statusParam] : undefined,
    categoryParam: categoryParam ?? undefined,
    categoryId:
      categoryParam === undefined || categoryParam === null
        ? undefined
        : categoryParam === "tanpa"
          ? null
          : categoryParam,
    flaggedOnly,
    flaggedParam: flaggedOnly ? "1" : undefined,
  };
}

/** Nilai `qris` di query string laporan pembayaran/transaksi. */
export const QRIS_STATUS_PARAMS = {
  menunggu: "PENDING",
  terverifikasi: "VERIFIED",
  bermasalah: "DISPUTED",
} as const;
export type QrisStatusParam = keyof typeof QRIS_STATUS_PARAMS;

export const QRIS_STATUS_LABELS = {
  PENDING: "Menunggu",
  VERIFIED: "Terverifikasi",
  DISPUTED: "Bermasalah",
} as const;

/**
 * Baca filter transaksi/QRIS dari query string: `method` (`CASH`|`QRIS`|`SPLIT`),
 * `qris` (`menunggu`|`terverifikasi`|`bermasalah`), dan `tanpaRef=1`.
 */
export function parseTransactionListFilter(raw: {
  method?: string | null;
  qris?: string | null;
  tanpaRef?: string | null;
}): ReportTransactionListFilter & {
  qrisParam?: QrisStatusParam;
  missingRefParam?: "1";
} {
  const qrisParam =
    raw.qris && raw.qris in QRIS_STATUS_PARAMS
      ? (raw.qris as QrisStatusParam)
      : undefined;
  const missingRefOnly = raw.tanpaRef === "1";
  const paymentMethod: PaymentMethod | undefined =
    raw.method === "CASH" || raw.method === "QRIS" || raw.method === "SPLIT"
      ? raw.method
      : qrisParam || missingRefOnly
        ? "QRIS"
        : undefined;
  return {
    paymentMethod,
    qrisParam,
    qrisStatus: qrisParam ? QRIS_STATUS_PARAMS[qrisParam] : undefined,
    missingRefOnly,
    missingRefParam: missingRefOnly ? "1" : undefined,
  };
}

/** Nilai `status` di query string riwayat shift. */
export const SHIFT_STATUS_PARAMS = { aktif: "OPEN", selesai: "CLOSED" } as const;
export type ShiftStatusParam = keyof typeof SHIFT_STATUS_PARAMS;

/**
 * Baca filter riwayat shift dari query string (`status=aktif|selesai`,
 * `selisih=1`). Dipakai halaman *Riwayat shift* dan ekspor CSV `shift`.
 */
export function parseShiftListFilter(raw: {
  status?: string | null;
  selisih?: string | null;
}): ReportShiftListFilter & { statusParam?: ShiftStatusParam } {
  const statusParam =
    raw.status && raw.status in SHIFT_STATUS_PARAMS
      ? (raw.status as ShiftStatusParam)
      : undefined;
  return {
    statusParam,
    status: statusParam ? SHIFT_STATUS_PARAMS[statusParam] : undefined,
    varianceOnly: raw.selisih === "1",
  };
}
