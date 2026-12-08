import { jakartaDateKey } from "./format";
import type { ReportFilters } from "@/queries/shared";
import { isUuid } from "./validation";

/** Rentang laporan maksimal, agar query tetap ringan. */
export const MAX_REPORT_DAYS = 92;

export type ReportSearchParams = {
  from?: string | string[];
  to?: string | string[];
  branchId?: string | string[];
  staffId?: string | string[];
  businessUnitId?: string | string[];
};

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function validDateKey(value: string | undefined): string | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00+07:00`);
  if (Number.isNaN(date.getTime())) return null;
  // Tolak tanggal yang tidak ada di kalender (mis. 2026-02-31): JS menggesernya
  // ke bulan berikutnya, jadi hasil format ulangnya tidak sama.
  return jakartaDateKey(date) === value ? value : null;
}

export function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return jakartaDateKey(date);
}

/**
 * Baca filter laporan (`from`, `to`, `branchId`, `staffId`) dari query string.
 * Tanggal tidak valid jatuh ke hari ini, rentang terbalik ditukar, dan rentang
 * lebih dari {@link MAX_REPORT_DAYS} hari dipotong.
 */
export function parseReportFilters(query: ReportSearchParams) {
  const today = jakartaDateKey();
  let fromKey = validDateKey(first(query.from)) ?? today;
  let toKey = validDateKey(first(query.to)) ?? today;
  let rangeWarning: string | null = null;

  if (fromKey > toKey) [fromKey, toKey] = [toKey, fromKey];

  const spanDays =
    (new Date(`${toKey}T12:00:00+07:00`).getTime() -
      new Date(`${fromKey}T12:00:00+07:00`).getTime()) /
      86_400_000 +
    1;
  if (spanDays > MAX_REPORT_DAYS) {
    toKey = addDays(fromKey, MAX_REPORT_DAYS - 1);
    rangeWarning = `Rentang dibatasi maksimal ${MAX_REPORT_DAYS} hari agar laporan tetap ringan.`;
  }

  const branchId = first(query.branchId);
  const staffId = first(query.staffId);
  const businessUnitId = first(query.businessUnitId);
  const filters: ReportFilters = {
    fromKey,
    toKey,
    branchId: isUuid(branchId) ? branchId : undefined,
    staffId: isUuid(staffId) ? staffId : undefined,
    businessUnitId: isUuid(businessUnitId) ? businessUnitId : undefined,
  };

  return { filters, today, rangeWarning };
}

/** Query string filter laporan, untuk link antar-halaman laporan dan ekspor. */
export function reportQuery(filters: ReportFilters) {
  const params = new URLSearchParams({ from: filters.fromKey, to: filters.toKey });
  if (filters.branchId) params.set("branchId", filters.branchId);
  if (filters.staffId) params.set("staffId", filters.staffId);
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  return params.toString();
}
