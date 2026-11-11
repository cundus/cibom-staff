import { formatDateTime, jakartaRange } from "@/lib/format";
import {
  getReportExpenses,
  getReportFilterOptions,
  getReportShifts,
  getShiftSalesAggregates,
} from "@/queries/reports";
import {
  getBranchSales,
  getDailySeries,
  getRecentTransactionList,
  getSalesMetrics,
  getTopProducts,
  getTransactionsForExport,
} from "@/queries/sales";
import type { DateFilter, ReportFilters } from "@/queries/shared";
import { ServiceError } from "./errors";

function toDateFilter(filters: ReportFilters): DateFilter {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  return { from, to, branchId: filters.branchId, staffId: filters.staffId };
}

/**
 * Data lengkap halaman laporan admin: metrik, grafik, produk terlaris,
 * performa cabang (dikurangi pengeluaran), dan daftar shift.
 */
export async function getReportData(filters: ReportFilters) {
  const dateFilter = toDateFilter(filters);

  const [
    metrics,
    series,
    topProducts,
    recentTransactions,
    shiftRows,
    branchSales,
    { staffOptions, branchOptions },
    expenses,
  ] = await Promise.all([
    getSalesMetrics(dateFilter),
    getDailySeries(dateFilter),
    getTopProducts(dateFilter, 8),
    getRecentTransactionList(dateFilter, 12),
    getReportShifts(filters),
    getBranchSales(dateFilter),
    getReportFilterOptions(),
    getReportExpenses(filters),
  ]);

  // Active shifts keep their live totals in the transactions table, so derive
  // per-shift totals instead of relying only on the closed-shift snapshot.
  const shiftAggregates = await getShiftSalesAggregates(
    shiftRows.map((row) => row.id),
  );
  const aggregateByShift = new Map(
    shiftAggregates.map((row) => [row.shiftId, row]),
  );

  const closedShifts = shiftRows.filter((row) => row.status === "CLOSED");
  const cashVariance = closedShifts.reduce(
    (sum, row) => sum + (row.cashDifference ?? 0),
    0,
  );
  const totalExpenses = expenses.reduce((sum, row) => sum + row.amount, 0);

  const branchesWithExpenses = new Map(
    branchSales.map((row) => [row.branchId, { ...row, totalExpenses: 0 }]),
  );
  for (const expense of expenses) {
    const branch = branchesWithExpenses.get(expense.branchId) ?? {
      branchId: expense.branchId,
      branchName: expense.branchName,
      totalSales: 0,
      transactionCount: 0,
      totalExpenses: 0,
    };
    branch.totalExpenses += expense.amount;
    branchesWithExpenses.set(expense.branchId, branch);
  }

  return {
    filters,
    metrics: {
      ...metrics,
      totalExpenses,
      netSales: metrics.totalSales - totalExpenses,
    },
    series,
    topProducts,
    recentTransactions,
    expenses: expenses.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    branchRows: [...branchesWithExpenses.values()]
      .map((row) => ({ ...row, netSales: row.totalSales - row.totalExpenses }))
      .sort((a, b) => b.totalSales - a.totalSales),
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
    cashVariance,
    closedShiftCount: closedShifts.length,
    activeShiftCount: shiftRows.length - closedShifts.length,
    staffOptions,
    branchOptions,
  };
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

function csvCell(value: string | number | null) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

function csvLine(cells: (string | number | null)[]) {
  return cells.map(csvCell).join(",");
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
    getReportExpenses(filters),
  ]);
  if (rows.length > MAX_EXPORT_ROWS) {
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
