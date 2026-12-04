import { fillDailySeries } from "@/lib/daily-series";
import { detectExpenseAnomalies } from "@/lib/expense-rules";
import { calculateExpectedCash } from "@/lib/shift-cash";
import { formatDateTime, jakartaRange } from "@/lib/format";
import { isUuid } from "@/lib/validation";
import {
  addDays,
  parseReportFilters,
  type ReportSearchParams,
} from "@/lib/report-filters";
import {
  getCashSummary,
  getFirstTransactionYear,
  getMonthlyTotals,
  getActiveReportBranches,
  getActiveReportStaff,
  getExpenseTotalsByBranch,
  getExpenseTotalsByCategory,
  getExpenseTotalsByStaff,
  getSalesByStaff,
  getShiftTotalsByStaff,
  getExpenseTotalsByDay,
  getReportExpenses,
  getReportFilterOptions,
  getReportProducts,
  getReportShifts,
  getReportStock,
  getReportShiftStats,
  getShiftSalesAggregates,
  getShiftTotalsByBranch,
  listReportCash,
  listReportExpenses,
  listReportShifts,
  listReportTransactions,
  type PaymentMethod,
  type ReportCashSortKey,
  type ReportExpenseListFilter,
  type ReportShiftListFilter,
  type ReportTransactionListFilter,
} from "@/queries/reports";
import {
  getBranchSales,
  getDailySeries,
  getRecentTransactionList,
  getSalesMetrics,
  getSalesPatterns,
  getTopProducts,
  getTransactionsForExport,
} from "@/queries/sales";
import type { DateFilter, ReportFilters, TableQuery } from "@/queries/shared";
import { ServiceError } from "./errors";

function toDateFilter(filters: ReportFilters): DateFilter {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  return { from, to, branchId: filters.branchId, staffId: filters.staffId };
}

/**
 * Filter laporan dari query string beserta pilihan cabang/staff untuk form
 * filter. Dipakai semua halaman di `/admin/laporan`.
 */
export async function getReportContext(query: ReportSearchParams) {
  const parsed = parseReportFilters(query);
  const options = await getReportFilterOptions();
  return { ...parsed, ...options };
}

export type ReportContext = Awaited<ReturnType<typeof getReportContext>>;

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

/**
 * Rekap pengeluaran per kategori untuk laporan *Pengeluaran* (L11), urut
 * total terbesar. Pengeluaran lama tanpa kategori dikelompokkan sendiri.
 */
export async function getExpenseCategoryReport(filters: ReportFilters) {
  const rows = await getExpenseTotalsByCategory(filters);
  return rows
    .map((row) => ({
      ...row,
      categoryName: row.categoryName ?? "Tanpa kategori",
      key: row.categoryId ?? "tanpa",
    }))
    .sort((a, b) => b.totalExpenses - a.totalExpenses || b.rejectedExpenses - a.rejectedExpenses);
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
 * Baca filter transaksi/QRIS dari query string: `method` (`CASH`|`QRIS`),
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
  const paymentMethod =
    raw.method === "CASH" || raw.method === "QRIS"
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

/** Rentang dengan panjang yang sama, tepat sebelum rentang filter. */
export function previousPeriod(filters: ReportFilters): ReportFilters {
  const days =
    Math.round(
      (new Date(`${filters.toKey}T12:00:00+07:00`).getTime() -
        new Date(`${filters.fromKey}T12:00:00+07:00`).getTime()) /
        86_400_000,
    ) + 1;
  return {
    ...filters,
    fromKey: addDays(filters.fromKey, -days),
    toKey: addDays(filters.fromKey, -1),
  };
}

/**
 * Total omzet, transaksi, pengeluaran, dan hasil bersih untuk periode
 * sebelumnya (filter cabang/staff sama), untuk perbandingan di kartu ringkasan.
 */
export async function getPreviousPeriodTotals(filters: ReportFilters) {
  const range = previousPeriod(filters);
  const [metrics, expenses] = await Promise.all([
    getSalesMetrics(toDateFilter(range)),
    getExpenseTotalsByBranch(range),
  ]);
  const totalExpenses = expenses.reduce((sum, row) => sum + row.totalExpenses, 0);
  return {
    range: { fromKey: range.fromKey, toKey: range.toKey },
    totalSales: metrics.totalSales,
    totalTransactions: metrics.totalTransactions,
    totalExpenses,
    netSales: metrics.totalSales - totalExpenses,
  };
}

export type PreviousPeriodTotals = Awaited<
  ReturnType<typeof getPreviousPeriodTotals>
>;

/** Jumlah baris shift dan pengeluaran terbaru yang tampil di halaman ringkasan. */
export const REPORT_HUB_RECENT_LIMIT = 5;

/**
 * Data halaman ringkasan laporan admin: metrik, grafik, produk terlaris,
 * performa cabang (dikurangi pengeluaran), serta beberapa shift dan
 * pengeluaran terbaru. Semua total dihitung di database; daftar lengkap ada
 * di sub-halaman laporan yang ber-paginasi.
 */
export async function getReportData(filters: ReportFilters) {
  const dateFilter = toDateFilter(filters);

  const [
    metrics,
    series,
    topProducts,
    recentTransactions,
    shiftRows,
    shiftStats,
    branchSales,
    { staffOptions, branchOptions },
    recentExpenses,
    expenseByBranch,
    activeBranches,
    shiftTotalsByBranch,
    previous,
  ] = await Promise.all([
    getSalesMetrics(dateFilter),
    getDailySeries(dateFilter),
    getTopProducts(dateFilter, 8),
    getRecentTransactionList(dateFilter, 12),
    getReportShifts(filters, REPORT_HUB_RECENT_LIMIT),
    getReportShiftStats(filters),
    getBranchSales(dateFilter),
    getReportFilterOptions(),
    getReportExpenses(filters, REPORT_HUB_RECENT_LIMIT),
    getExpenseTotalsByBranch(filters),
    getActiveReportBranches(filters),
    getShiftTotalsByBranch(filters),
    getPreviousPeriodTotals(filters),
  ]);

  // Active shifts keep their live totals in the transactions table, so derive
  // per-shift totals instead of relying only on the closed-shift snapshot.
  const shiftAggregates = await getShiftSalesAggregates(
    shiftRows.map((row) => row.id),
  );
  const aggregateByShift = new Map(
    shiftAggregates.map((row) => [row.shiftId, row]),
  );

  const totalExpenses = expenseByBranch.reduce((sum, row) => sum + row.totalExpenses, 0);
  const expenseCount = expenseByBranch.reduce((sum, row) => sum + row.expenseCount, 0);


  return {
    filters,
    metrics: {
      ...metrics,
      totalExpenses,
      netSales: metrics.totalSales - totalExpenses,
    },
    previous,
    series,
    topProducts,
    recentTransactions,
    expenses: recentExpenses.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    expenseCount,
    branchRows: mergeBranchReport(filters, {
      branches: activeBranches,
      sales: branchSales,
      expenses: expenseByBranch,
      shifts: shiftTotalsByBranch,
    }),
    shifts: shiftRows.map((row) => {
      const aggregate = aggregateByShift.get(row.id);
      const totalSales = aggregate?.totalSales ?? row.totalSales;
      return {
        ...row,
        totalSales,
        netSales: totalSales - row.totalExpenses,
        totalTransactions:
          aggregate?.totalTransactions ?? row.totalTransactions,
        openedAt: row.openedAt.toISOString(),
        closedAt: row.closedAt?.toISOString() ?? null,
      };
    }),
    shiftCount: shiftStats.totalShifts,
    cashVariance: shiftStats.cashVariance,
    closedShiftCount: shiftStats.closedShifts,
    activeShiftCount: shiftStats.activeShifts,
    staffOptions,
    branchOptions,
  };
}

type BranchSalesRow = Awaited<ReturnType<typeof getBranchSales>>[number];
type BranchExpenseRow = Awaited<ReturnType<typeof getExpenseTotalsByBranch>>[number];
type BranchShiftRow = Awaited<ReturnType<typeof getShiftTotalsByBranch>>[number];

/**
 * Satu baris per cabang: cabang aktif (sesuai filter cabang) selalu tampil
 * walau tanpa penjualan, ditambah cabang lain yang punya data di periode itu.
 * Saat filter staff aktif, hanya cabang yang punya data yang ditampilkan.
 *
 * Omzet dan pengeluaran memakai waktu pencatatan; jumlah shift, rata-rata per
 * shift, dan selisih kas memakai tanggal buka shift.
 */
function mergeBranchReport(
  filters: ReportFilters,
  data: {
    branches: { branchId: string; branchName: string }[];
    sales: BranchSalesRow[];
    expenses: BranchExpenseRow[];
    shifts: BranchShiftRow[];
  },
) {
  const byBranch = new Map<
    string,
    {
      branchId: string;
      branchName: string;
      totalSales: number;
      transactionCount: number;
      totalExpenses: number;
      expenseCount: number;
      shiftCount: number;
      shiftSales: number;
      cashDifference: number;
    }
  >();
  const ensure = (branchId: string, branchName: string) => {
    let row = byBranch.get(branchId);
    if (!row) {
      row = {
        branchId,
        branchName,
        totalSales: 0,
        transactionCount: 0,
        totalExpenses: 0,
        expenseCount: 0,
        shiftCount: 0,
        shiftSales: 0,
        cashDifference: 0,
      };
      byBranch.set(branchId, row);
    }
    return row;
  };

  if (!filters.staffId) {
    for (const branch of data.branches) ensure(branch.branchId, branch.branchName);
  }
  for (const sale of data.sales) {
    const row = ensure(sale.branchId, sale.branchName);
    row.totalSales += sale.totalSales;
    row.transactionCount += sale.transactionCount;
  }
  for (const expense of data.expenses) {
    const row = ensure(expense.branchId, expense.branchName);
    row.totalExpenses += expense.totalExpenses;
    row.expenseCount += expense.expenseCount;
  }
  for (const shift of data.shifts) {
    const row = ensure(shift.branchId, shift.branchName);
    row.shiftCount += shift.shiftCount;
    row.shiftSales += shift.shiftSales;
    row.cashDifference += shift.cashDifference;
  }

  return [...byBranch.values()]
    .map(({ shiftSales, ...row }) => ({
      ...row,
      netSales: row.totalSales - row.totalExpenses,
      averagePerShift:
        row.shiftCount > 0 ? Math.round(shiftSales / row.shiftCount) : 0,
    }))
    .sort(
      (a, b) =>
        b.totalSales - a.totalSales || a.branchName.localeCompare(b.branchName),
    );
}

/** Data halaman detail *Performa cabang*. */
export async function getBranchReport(filters: ReportFilters) {
  const [branches, sales, expenses, shifts] = await Promise.all([
    getActiveReportBranches(filters),
    getBranchSales(toDateFilter(filters)),
    getExpenseTotalsByBranch(filters),
    getShiftTotalsByBranch(filters),
  ]);
  return mergeBranchReport(filters, { branches, sales, expenses, shifts });
}

/**
 * Data halaman *Kinerja staff*: satu baris per staff. Staff aktif selalu tampil
 * kecuali filter cabang aktif (hanya staff yang punya data di cabang itu).
 *
 * Omzet, transaksi, dan pengeluaran memakai waktu pencatatan (jumlahnya sama
 * dengan ikhtisar); jumlah shift, rata-rata per shift, dan selisih kas memakai
 * tanggal buka shift.
 */
export async function getStaffReport(filters: ReportFilters) {
  const [staff, sales, expenses, shiftTotals] = await Promise.all([
    getActiveReportStaff(filters),
    getSalesByStaff(filters),
    getExpenseTotalsByStaff(filters),
    getShiftTotalsByStaff(filters),
  ]);

  const byStaff = new Map<
    string,
    {
      staffId: string;
      staffName: string;
      totalSales: number;
      transactionCount: number;
      totalExpenses: number;
      expenseCount: number;
      shiftCount: number;
      shiftSales: number;
      cashShortage: number;
      cashOverage: number;
      varianceShifts: number;
    }
  >();
  const ensure = (staffId: string, staffName: string) => {
    let row = byStaff.get(staffId);
    if (!row) {
      row = {
        staffId,
        staffName,
        totalSales: 0,
        transactionCount: 0,
        totalExpenses: 0,
        expenseCount: 0,
        shiftCount: 0,
        shiftSales: 0,
        cashShortage: 0,
        cashOverage: 0,
        varianceShifts: 0,
      };
      byStaff.set(staffId, row);
    }
    return row;
  };

  if (!filters.branchId) {
    for (const person of staff) ensure(person.staffId, person.staffName);
  }
  for (const sale of sales) {
    const row = ensure(sale.staffId, sale.staffName);
    row.totalSales += sale.totalSales;
    row.transactionCount += sale.transactionCount;
  }
  for (const expense of expenses) {
    const row = ensure(expense.staffId, expense.staffName);
    row.totalExpenses += expense.totalExpenses;
    row.expenseCount += expense.expenseCount;
  }
  for (const shift of shiftTotals) {
    const row = ensure(shift.staffId, shift.staffName);
    row.shiftCount += shift.shiftCount;
    row.shiftSales += shift.shiftSales;
    row.cashShortage += shift.cashShortage;
    row.cashOverage += shift.cashOverage;
    row.varianceShifts += shift.varianceShifts;
  }

  return [...byStaff.values()]
    .map(({ shiftSales, ...row }) => ({
      ...row,
      netSales: row.totalSales - row.totalExpenses,
      cashDifference: row.cashShortage + row.cashOverage,
      averagePerShift:
        row.shiftCount > 0 ? Math.round(shiftSales / row.shiftCount) : 0,
    }))
    .sort(
      (a, b) =>
        b.totalSales - a.totalSales || a.staffName.localeCompare(b.staffName),
    );
}

/** Tampilan laporan *Kas & setoran* (`lihat=`). */
export const CASH_VIEWS = ["shift", "hari", "cabang"] as const;
export type CashView = (typeof CASH_VIEWS)[number];

/**
 * Kas per shift untuk laporan *Kas & setoran*. Kas seharusnya dihitung dengan
 * `calculateExpectedCash` (sama dengan halaman tutup shift); untuk shift yang
 * sudah ditutup dibandingkan dengan `shifts.expected_cash`.
 *
 * Kewajiban setor final (AUDIT F01) hanya dikurangi pengeluaran yang
 * disetujui. Selisih final baru ada bila shift sudah ditutup dan tidak ada
 * pengeluaran yang masih menunggu persetujuan.
 */
export async function getCashReport(
  filters: ReportFilters,
  table: TableQuery<ReportCashSortKey>,
) {
  const { rows, total } = await listReportCash(filters, table);
  return {
    total,
    rows: rows.map((row) => {
      const expectedCash = calculateExpectedCash(
        row.openingCash,
        row.cashSales,
        row.totalExpenses,
      );
      return {
        ...row,
        expectedCash,
        expectedMismatch:
          row.status === "CLOSED" &&
          row.storedExpectedCash !== null &&
          row.storedExpectedCash !== expectedCash,
        ...finalSettlement({
          closed: row.status === "CLOSED",
          openingCash: row.openingCash,
          cashSales: row.cashSales,
          pendingQrisSales: row.pendingQrisSales,
          disputedQrisSales: row.disputedQrisSales,
          totalExpenses: row.totalExpenses,
          approvedExpenses: row.approvedExpenses,
          closingCash: row.closingCash,
          actualSettlement: row.actualSettlement,
          allSettlementsVerified: row.settlementStatus === "VERIFIED",
        }),
      };
    }),
  };
}

/**
 * Kewajiban setor final = modal + tunai + QRIS bermasalah − pengeluaran
 * disetujui. `finalDifference` membandingkan uang fisik saat tutup shift
 * terhadap kewajiban final, sedangkan `settlementDifference` membandingkan
 * setoran aktual yang sudah diterima & diverifikasi admin (L13, AUDIT F04).
 */
function finalSettlement(input: {
  closed: boolean;
  openingCash: number;
  cashSales: number;
  pendingQrisSales: number;
  disputedQrisSales: number;
  totalExpenses: number;
  approvedExpenses: number;
  closingCash: number | null;
  actualSettlement: number | null;
  allSettlementsVerified: boolean;
}) {
  const pendingExpenses = input.totalExpenses - input.approvedExpenses;
  const ready =
    input.closed && pendingExpenses === 0 && input.pendingQrisSales === 0;
  const finalObligation =
    calculateExpectedCash(
      input.openingCash,
      input.cashSales,
      input.approvedExpenses,
    ) + input.disputedQrisSales;
  return {
    pendingExpenses,
    pendingQrisSales: input.pendingQrisSales,
    disputedQrisSales: input.disputedQrisSales,
    finalObligation,
    finalDifference:
      ready && input.closingCash !== null
        ? input.closingCash - finalObligation
        : null,
    settlementDifference:
      ready && input.allSettlementsVerified && input.actualSettlement !== null
        ? input.actualSettlement - finalObligation
        : null,
  };
}

/** Ringkasan kas (shift selesai) per tanggal buka atau per cabang. */
export async function getCashSummaryReport(
  filters: ReportFilters,
  view: "hari" | "cabang",
) {
  const rows = await getCashSummary(filters, view === "hari" ? "day" : "branch");
  return rows.map((row) => ({
    ...row,
    expectedCash: calculateExpectedCash(
      row.openingCash,
      row.cashSales,
      row.totalExpenses,
    ),
    ...finalSettlement({
      closed: row.closedCount > 0,
      openingCash: row.openingCash,
      cashSales: row.cashSales,
      pendingQrisSales: row.pendingQrisSales,
      disputedQrisSales: row.disputedQrisSales,
      totalExpenses: row.totalExpenses,
      approvedExpenses: row.approvedExpenses,
      closingCash: row.closingCash,
      actualSettlement: row.actualSettlement,
      allSettlementsVerified:
        row.closedCount > 0 && row.verifiedSettlementCount === row.closedCount,
    }),
  }));
}

export const MONTH_LABELS = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
] as const;

/**
 * Tahun laporan bulanan dari query string (`tahun`), dibatasi antara tahun
 * transaksi pertama dan tahun berjalan. Juga daftar tahun untuk pilihan.
 */
export async function getMonthlyYearOptions(
  rawYear: string | null | undefined,
  todayKey: string,
) {
  const currentYear = Number(todayKey.slice(0, 4));
  const firstYear = Math.min((await getFirstTransactionYear()) ?? currentYear, currentYear);
  const parsed = Number(rawYear);
  const year =
    Number.isInteger(parsed) && parsed >= firstYear && parsed <= currentYear
      ? parsed
      : currentYear;
  const years: number[] = [];
  for (let y = currentYear; y >= firstYear; y -= 1) years.push(y);
  return { year, years, currentYear };
}

/**
 * Rekap 12 bulan untuk `year` beserta bulan yang sama tahun sebelumnya.
 * Filter cabang/staff mengikuti filter laporan; tanggal diabaikan.
 */
export async function getMonthlyReport(
  year: number,
  entity: { branchId?: string; staffId?: string },
) {
  const { sales, expenses, shiftCounts } = await getMonthlyTotals({
    fromKey: `${year - 1}-01-01`,
    toKey: `${year}-12-31`,
    ...entity,
  });
  const salesBy = new Map(sales.map((row) => [row.month, row]));
  const expenseBy = new Map(expenses.map((row) => [row.month, row.totalExpenses]));
  const shiftBy = new Map(shiftCounts.map((row) => [row.month, row.shiftCount]));

  const monthTotals = (key: string) => {
    const sale = salesBy.get(key);
    const totalSales = sale?.totalSales ?? 0;
    const totalExpenses = expenseBy.get(key) ?? 0;
    return {
      totalSales,
      cashSales: sale?.cashSales ?? 0,
      qrisSales: sale?.qrisSales ?? 0,
      transactionCount: sale?.transactionCount ?? 0,
      totalExpenses,
      netSales: totalSales - totalExpenses,
      shiftCount: shiftBy.get(key) ?? 0,
    };
  };

  return MONTH_LABELS.map((label, index) => {
    const mm = String(index + 1).padStart(2, "0");
    return {
      month: `${year}-${mm}`,
      label,
      ...monthTotals(`${year}-${mm}`),
      previous: monthTotals(`${year - 1}-${mm}`),
    };
  });
}

const WEEKDAY_LABELS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

/**
 * Pola penjualan untuk halaman *Tren omzet*: 24 jam dan 7 hari (Senin dulu),
 * lengkap dengan nilai nol, plus berapa kali tiap hari muncul dalam periode
 * agar rata-rata per hari bisa dihitung.
 */
export async function getSalesPatternReport(filters: ReportFilters) {
  const { byHour, byWeekday } = await getSalesPatterns(toDateFilter(filters));
  const hourMap = new Map(byHour.map((row) => [row.hour, row]));
  const weekdayMap = new Map(byWeekday.map((row) => [row.weekday, row]));

  const occurrences = Array<number>(7).fill(0);
  for (
    let key = filters.fromKey;
    key <= filters.toKey;
    key = addDays(key, 1)
  ) {
    const isoDay = ((new Date(`${key}T12:00:00+07:00`).getUTCDay() + 6) % 7) + 1;
    occurrences[isoDay - 1] += 1;
  }

  return {
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      total: hourMap.get(hour)?.total ?? 0,
      count: hourMap.get(hour)?.count ?? 0,
    })),
    weekdays: WEEKDAY_LABELS.map((label, index) => {
      const row = weekdayMap.get(index + 1);
      const days = occurrences[index];
      const total = row?.total ?? 0;
      return {
        weekday: index + 1,
        label,
        total,
        count: row?.count ?? 0,
        days,
        averagePerDay: days > 0 ? Math.round(total / days) : 0,
      };
    }),
  };
}

/**
 * Deret harian lengkap (hari kosong bernilai 0) untuk halaman *Tren omzet*
 * dan *Pembayaran*: omzet, tunai, QRIS, transaksi, dan pengeluaran per hari.
 */
export async function getDailyReport(filters: ReportFilters) {
  const [series, expenseTotals] = await Promise.all([
    getDailySeries(toDateFilter(filters)),
    getExpenseTotalsByDay(filters),
  ]);
  const expenseByDay = new Map(
    expenseTotals.map((row) => [row.date, row.totalExpenses]),
  );
  return fillDailySeries(filters.fromKey, filters.toKey, series).map((day) => {
    const totalExpenses = expenseByDay.get(day.date) ?? 0;
    return { ...day, totalExpenses, netSales: day.total - totalExpenses };
  });
}

/** Persentase laku (terjual ÷ stok awal), 0 bila tidak ada stok. */
export function sellThroughPercent(sold: number, opening: number) {
  return opening > 0 ? (sold / opening) * 100 : 0;
}

export const EXPENSE_STATUS_LABELS = {
  PENDING: "Menunggu",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
} as const;

export const MAX_EXPORT_ROWS = 10_000;

const CSV_HEADER = [
  "No. Invoice",
  "Waktu",
  "Cabang",
  "Staff",
  "Metode",
  "Total",
  "Uang Diterima",
  "Kembalian",
  "Catatan",
  "Jenis",
  "Pengeluaran",
  "Hasil setelah pengeluaran",
  "Shift",
];

/**
 * Teks yang diawali karakter ini dibaca Excel/Sheets sebagai formula. Nilainya
 * bisa berasal dari input staff (catatan, keterangan pengeluaran, nama produk),
 * jadi diberi awalan `'` agar selalu tampil sebagai teks biasa.
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | null) {
  if (typeof value === "number") return `"${value}"`;
  const raw = value ?? "";
  const text = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return `"${text.replaceAll('"', '""')}"`;
}

function csvLine(cells: (string | number | null)[]) {
  return cells.map(csvCell).join(",");
}

export const REPORT_EXPORT_TYPES = [
  "keuangan",
  "omzet",
  "cabang",
  "shift",
  "pembayaran",
  "qris",
  "pengeluaran",
  "produk",
  "stok",
  "staff",
  "kas",
  "bulanan",
  "transaksi",
] as const;
export type ReportExportType = (typeof REPORT_EXPORT_TYPES)[number];

function csvFile(
  type: ReportExportType,
  filters: ReportFilters,
  header: string[],
  rows: (string | number | null)[][],
) {
  const lines = [csvLine(header), ...rows.map(csvLine)];
  return {
    filename: `cibom-${type}-${filters.fromKey}_${filters.toKey}.csv`,
    content: `\uFEFF${lines.join("\r\n")}`,
  };
}

function tooManyRows(): never {
  throw new ServiceError(
    "Maksimal 10.000 baris per ekspor. Persempit rentang tanggal atau filter.",
    400,
  );
}

/** Semua baris (plus satu untuk deteksi overflow), urut terbaru. */
function allRows<S extends string>(sort: S): TableQuery<S> {
  return { sort, dir: "desc", q: "", pageSize: MAX_EXPORT_ROWS + 1, offset: 0 };
}

/**
 * CSV untuk satu halaman detail laporan. `keuangan` adalah ekspor gabungan
 * penjualan + pengeluaran yang dipakai di halaman ringkasan.
 */
export async function buildReportCsv(
  type: ReportExportType,
  filters: ReportFilters,
  options: {
    paymentMethod?: PaymentMethod;
    transaction?: ReportTransactionListFilter;
    shift?: ReportShiftListFilter;
    stockPerBranch?: boolean;
    cashView?: CashView;
    year?: number;
    expense?: ReportExpenseListFilter;
  } = {},
) {
  switch (type) {
    case "keuangan":
      return buildFinanceCsv(filters);

    case "omzet":
    case "pembayaran": {
      const days = await getDailyReport(filters);
      if (type === "omzet") {
        return csvFile(type, filters,
          ["Tanggal", "Transaksi", "Omzet", "Pengeluaran", "Hasil setelah pengeluaran"],
          days.map((d) => [d.date, d.count, d.total, d.totalExpenses, d.netSales]));
      }
      return csvFile(type, filters,
        ["Tanggal", "Transaksi", "Tunai", "QRIS", "Total"],
        days.map((d) => [d.date, d.count, d.cash, d.qris, d.total]));
    }

    case "qris": {
      const { rows } = await listReportTransactions(
        {
          ...filters,
          ...options.transaction,
          paymentMethod: "QRIS",
        },
        allRows("createdAt"),
      );
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      return csvFile(type, filters,
        ["Waktu", "No. Invoice", "Cabang", "Staff", "Total", "Referensi QRIS", "Status rekonsiliasi", "Catatan rekonsiliasi", "Catatan kasir", "Shift"],
        rows.map((r) => [
          formatDateTime(r.createdAt),
          r.invoiceNumber,
          r.branchName,
          r.staffName,
          r.total,
          r.qrisReference ?? "",
          r.qrisStatus ? QRIS_STATUS_LABELS[r.qrisStatus] : "",
          r.qrisReviewNote ?? "",
          r.note ?? "",
          r.shiftId,
        ]));
    }

    case "cabang": {
      const rows = await getBranchReport(filters);
      return csvFile(type, filters,
        ["Cabang", "Transaksi", "Omzet", "Jumlah pengeluaran", "Pengeluaran", "Hasil setelah pengeluaran", "Jumlah shift", "Rata-rata omzet per shift", "Selisih kas"],
        rows.map((r) => [r.branchName, r.transactionCount, r.totalSales, r.expenseCount, r.totalExpenses, r.netSales, r.shiftCount, r.averagePerShift, r.cashDifference]));
    }

    case "shift": {
      const { rows } = await listReportShifts(
        { ...filters, ...options.shift },
        allRows("openedAt"),
      );
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      return csvFile(type, filters,
        ["Dibuka", "Ditutup", "Status", "Staff", "Cabang", "Transaksi", "Omzet", "Pengeluaran", "Hasil setelah pengeluaran", "Selisih kas", "Shift"],
        rows.map((r) => [
          formatDateTime(r.openedAt), r.closedAt ? formatDateTime(r.closedAt) : "",
          r.status === "OPEN" ? "AKTIF" : "SELESAI", r.staffName, r.branchName,
          r.totalTransactions, r.totalSales, r.totalExpenses, r.netSales,
          r.status === "OPEN" ? "" : (r.cashDifference ?? 0), r.id,
        ]));
    }

    case "pengeluaran": {
      const { rows } = await listReportExpenses(
        { ...filters, ...options.expense },
        allRows("createdAt"),
      );
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      const flagLabels = {
        ABOVE_LIMIT: "Di atas batas",
        REPEATED: "Berulang di shift",
        NEAR_CLOSE: "Jelang tutup shift",
      } as const;
      return csvFile(type, filters,
        ["Waktu", "Cabang", "Staff", "Kategori", "Keterangan", "Jumlah", "Peringatan", "Alasan nominal besar", "Status", "Catatan admin", "Shift"],
        rows.map((r) => {
          const flags = detectExpenseAnomalies({
            isAboveLimit: r.isAboveLimit,
            shiftExpenseCount: r.shiftExpenseCount,
            createdAt: r.createdAt,
            shiftClosedAt: r.shiftClosedAt,
          }).map((f) => flagLabels[f]).join("; ");
          return [
            formatDateTime(r.createdAt),
            r.branchName,
            r.staffName,
            r.categoryName ?? "",
            r.description,
            r.amount,
            flags,
            r.limitReason ?? "",
            EXPENSE_STATUS_LABELS[r.status],
            r.reviewNote ?? "",
            r.shiftId,
          ];
        }));
    }

    case "produk": {
      const rows = await getReportProducts(filters);
      return csvFile(type, filters,
        ["Produk", "Kategori", "Terjual", "Transaksi", "Omzet"],
        rows.map((r) => [r.productName, r.category, r.quantity, r.transactionCount, r.revenue]));
    }

    case "stok": {
      const perBranch = options.stockPerBranch ?? false;
      const rows = await getReportStock(filters, { perBranch });
      return csvFile(type, filters,
        ["Produk", "Kategori", ...(perBranch ? ["Cabang"] : []), "Stok awal", "Restock", "Total stok", "Terjual", "Sisa tercatat", "Retur layak jual", "Waste", "Selisih fisik", "Nilai selisih fisik", "Laku (%)", "Nilai sisa tercatat", "Shift habis", "Jumlah shift"],
        rows.map((r) => [
          r.productName, r.category, ...(perBranch ? [r.branchName] : []),
          r.openingStock, r.restockedQty, r.totalStock, r.soldQty, r.remaining,
          r.countedShifts > 0 ? r.physicalStock : "",
          r.countedShifts > 0 ? r.wasteQty : "",
          r.countedShifts > 0 ? r.stockDifference : "",
          r.countedShifts > 0 ? r.stockDifferenceValue : "",
          Math.round(sellThroughPercent(r.soldQty, r.totalStock) * 10) / 10,
          r.remainingValue, r.soldOutShifts, r.shiftCount,
        ]));
    }

    case "staff": {
      const rows = await getStaffReport(filters);
      return csvFile(type, filters,
        ["Staff", "Jumlah shift", "Omzet", "Rata-rata omzet per shift", "Transaksi", "Pengeluaran", "Hasil setelah pengeluaran", "Kas kurang", "Kas lebih", "Total selisih kas", "Shift dengan selisih"],
        rows.map((r) => [
          r.staffName, r.shiftCount, r.totalSales, r.averagePerShift, r.transactionCount,
          r.totalExpenses, r.netSales, r.cashShortage, r.cashOverage, r.cashDifference, r.varianceShifts,
        ]));
    }

    case "kas": {
      const view = options.cashView ?? "shift";
      if (view === "shift") {
        const { rows } = await getCashReport(filters, allRows("openedAt"));
        if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
        return csvFile(type, filters,
          ["Dibuka", "Ditutup", "Status", "Staff", "Cabang", "Modal", "Penjualan tunai", "Pengeluaran", "Pengeluaran pending", "QRIS pending", "QRIS bermasalah", "Kas seharusnya", "Kas seharusnya (tersimpan)", "Kas dihitung", "Selisih hitung", "Kewajiban setor final", "Setoran aktual", "Status setoran", "Selisih setoran", "Catatan setoran", "Shift"],
          rows.map((r) => [
            formatDateTime(r.openedAt), r.closedAt ? formatDateTime(r.closedAt) : "",
            r.status === "OPEN" ? "AKTIF" : "SELESAI", r.staffName, r.branchName,
            r.openingCash, r.cashSales, r.totalExpenses, r.pendingExpenses, r.pendingQrisSales, r.disputedQrisSales, r.expectedCash,
            r.storedExpectedCash, r.closingCash,
            r.status === "OPEN" ? "" : (r.cashDifference ?? 0),
            r.finalObligation,
            r.actualSettlement,
            r.settlementStatus === "VERIFIED" ? "TERVERIFIKASI" : r.settlementStatus === "PENDING" ? "MENUNGGU" : "",
            r.settlementDifference,
            r.settlementNote ?? "",
            r.id,
          ]));
      }
      const rows = await getCashSummaryReport(filters, view);
      return csvFile(type, filters,
        [view === "hari" ? "Tanggal buka" : "Cabang", "Shift selesai", "Setoran terverifikasi", "Shift aktif", "Modal", "Penjualan tunai", "Pengeluaran", "Pengeluaran pending", "Kas seharusnya", "Kas dihitung", "Selisih hitung", "Kewajiban setor final", "Setoran aktual", "Selisih setoran"],
        rows.map((r) => [
          r.label, r.closedCount, r.verifiedSettlementCount, r.shiftCount - r.closedCount, r.openingCash,
          r.cashSales, r.totalExpenses, r.pendingExpenses, r.expectedCash, r.closingCash,
          r.cashDifference, r.finalObligation, r.actualSettlement, r.settlementDifference,
        ]));
    }

    case "bulanan": {
      const year = options.year ?? Number(filters.toKey.slice(0, 4));
      const rows = await getMonthlyReport(year, {
        branchId: filters.branchId,
        staffId: filters.staffId,
      });
      const lines = [
        csvLine(["Bulan", "Omzet", "Tunai", "QRIS", "Transaksi", "Pengeluaran", "Hasil setelah pengeluaran", "Jumlah shift", `Omzet ${year - 1}`, `Hasil ${year - 1}`]),
        ...rows.map((r) => csvLine([
          r.month, r.totalSales, r.cashSales, r.qrisSales, r.transactionCount,
          r.totalExpenses, r.netSales, r.shiftCount, r.previous.totalSales, r.previous.netSales,
        ])),
      ];
      return {
        filename: `cibom-bulanan-${year}.csv`,
        content: `\uFEFF${lines.join("\r\n")}`,
      };
    }

    case "transaksi": {
      const { rows } = await listReportTransactions(
        {
          ...filters,
          paymentMethod: options.paymentMethod,
          ...options.transaction,
        },
        allRows("createdAt"),
      );
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      return csvFile(type, filters,
        ["No. Invoice", "Waktu", "Cabang", "Staff", "Metode", "Referensi QRIS", "Status QRIS", "Item", "Total", "Catatan", "Shift"],
        rows.map((r) => [
          r.invoiceNumber,
          formatDateTime(r.createdAt),
          r.branchName,
          r.staffName,
          r.paymentMethod,
          r.qrisReference ?? "",
          r.qrisStatus ? QRIS_STATUS_LABELS[r.qrisStatus] : "",
          r.itemCount,
          r.total,
          r.note ?? "",
          r.shiftId,
        ]));
    }
  }
}

/**
 * Susun CSV keuangan (penjualan + pengeluaran, urut terbaru) untuk filter
 * laporan. Diawali BOM agar Excel membaca UTF-8 dengan benar.
 */
export async function buildFinanceCsv(filters: ReportFilters) {
  const dateFilter = toDateFilter(filters);
  if (
    Number.isNaN(dateFilter.from.getTime()) ||
    Number.isNaN(dateFilter.to.getTime()) ||
    dateFilter.from > dateFilter.to
  ) {
    throw new ServiceError("Rentang tanggal tidak valid.", 400);
  }

  const [rows, expenses] = await Promise.all([
    getTransactionsForExport(dateFilter, MAX_EXPORT_ROWS + 1),
    getReportExpenses(filters, MAX_EXPORT_ROWS + 1),
  ]);
  if (rows.length > MAX_EXPORT_ROWS || expenses.length > MAX_EXPORT_ROWS) {
    throw new ServiceError(
      "Maksimal 10.000 transaksi per ekspor. Persempit rentang tanggal atau filter.",
      400,
    );
  }

  // Pengeluaran yang ditolak/dibatalkan bukan uang keluar yang sah, jadi tidak
  // masuk buku kas.
  const countedExpenses = expenses.filter(
    (expense) =>
      expense.status !== "REJECTED" && expense.status !== "CANCELLED",
  );
  const entries = [
    ...rows.map((row) => ({
      createdAt: row.createdAt,
      cells: [
        row.invoiceNumber, formatDateTime(row.createdAt), row.branchName,
        row.staffName, row.paymentMethod, row.total, row.cashReceived,
        row.changeAmount, row.note ?? "", "PENJUALAN", 0, row.total, row.shiftId,
      ],
    })),
    ...countedExpenses.map((expense) => ({
      createdAt: expense.createdAt,
      cells: [
        "", formatDateTime(expense.createdAt), expense.branchName,
        expense.staffName, "CASH", 0, 0, 0, expense.description,
        "PENGELUARAN", expense.amount, -expense.amount, expense.shiftId,
      ],
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const totalSales = rows.reduce((sum, row) => sum + row.total, 0);
  const totalExpenses = countedExpenses.reduce((sum, row) => sum + row.amount, 0);
  const lines = [
    csvLine(CSV_HEADER),
    ...entries.map((entry) => csvLine(entry.cells)),
    csvLine(["TOTAL", "", "", "", "", totalSales, "", "", "", "RINGKASAN",
      totalExpenses, totalSales - totalExpenses, ""]),
  ];

  return {
    filename: `cibom-keuangan-${filters.fromKey}_${filters.toKey}.csv`,
    content: `﻿${lines.join("\r\n")}`,
  };
}
