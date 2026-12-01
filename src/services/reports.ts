import { fillDailySeries } from "@/lib/daily-series";
import { formatDateTime, jakartaRange } from "@/lib/format";
import {
  addDays,
  parseReportFilters,
  type ReportSearchParams,
} from "@/lib/report-filters";
import {
  getActiveReportBranches,
  getExpenseTotalsByBranch,
  getExpenseTotalsByDay,
  getReportExpenses,
  getReportFilterOptions,
  getReportProducts,
  getReportShifts,
  getReportShiftStats,
  getShiftSalesAggregates,
  getShiftTotalsByBranch,
  listReportShifts,
  listReportTransactions,
  type PaymentMethod,
  type ReportShiftListFilter,
} from "@/queries/reports";
import {
  getBranchSales,
  getDailySeries,
  getRecentTransactionList,
  getSalesMetrics,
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
  "pengeluaran",
  "produk",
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
  options: { paymentMethod?: PaymentMethod; shift?: ReportShiftListFilter } = {},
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
      const rows = await getReportExpenses(filters, MAX_EXPORT_ROWS + 1);
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      return csvFile(type, filters,
        ["Waktu", "Cabang", "Staff", "Keterangan", "Jumlah", "Shift"],
        rows.map((r) => [formatDateTime(r.createdAt), r.branchName, r.staffName, r.description, r.amount, r.shiftId]));
    }

    case "produk": {
      const rows = await getReportProducts(filters);
      return csvFile(type, filters,
        ["Produk", "Kategori", "Terjual", "Transaksi", "Omzet"],
        rows.map((r) => [r.productName, r.category, r.quantity, r.transactionCount, r.revenue]));
    }

    case "transaksi": {
      const { rows } = await listReportTransactions(
        { ...filters, paymentMethod: options.paymentMethod },
        allRows("createdAt"),
      );
      if (rows.length > MAX_EXPORT_ROWS) tooManyRows();
      return csvFile(type, filters,
        ["No. Invoice", "Waktu", "Cabang", "Staff", "Metode", "Item", "Total", "Catatan", "Shift"],
        rows.map((r) => [r.invoiceNumber, formatDateTime(r.createdAt), r.branchName, r.staffName, r.paymentMethod, r.itemCount, r.total, r.note ?? "", r.shiftId]));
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

  const entries = [
    ...rows.map((row) => ({
      createdAt: row.createdAt,
      cells: [
        row.invoiceNumber, formatDateTime(row.createdAt), row.branchName,
        row.staffName, row.paymentMethod, row.total, row.cashReceived,
        row.changeAmount, row.note ?? "", "PENJUALAN", 0, row.total, row.shiftId,
      ],
    })),
    ...expenses.map((expense) => ({
      createdAt: expense.createdAt,
      cells: [
        "", formatDateTime(expense.createdAt), expense.branchName,
        expense.staffName, "CASH", 0, 0, 0, expense.description,
        "PENGELUARAN", expense.amount, -expense.amount, expense.shiftId,
      ],
    })),
  ].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

  const totalSales = rows.reduce((sum, row) => sum + row.total, 0);
  const totalExpenses = expenses.reduce((sum, row) => sum + row.amount, 0);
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
