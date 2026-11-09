import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { branches, transactions, users } from "@/db/schema";
import { apiError, databaseError } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { formatDateTime, jakartaDateKey, jakartaRange } from "@/lib/format";
import { isUuid } from "@/lib/validation";
import { getReportExpenses } from "@/lib/queries";

function csvCell(value: string | number | null) {
  const text = String(value ?? "");
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: Request) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  try {
    const url = new URL(request.url);
    const today = jakartaDateKey();
    const fromKey = url.searchParams.get("from") ?? today;
    const toKey = url.searchParams.get("to") ?? today;
    const branchIdRaw = url.searchParams.get("branchId");
    const staffIdRaw = url.searchParams.get("staffId");
    const branchId = isUuid(branchIdRaw) ? branchIdRaw : undefined;
    const staffId = isUuid(staffIdRaw) ? staffIdRaw : undefined;

    if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey)) {
      return apiError("Format tanggal tidak valid.", 400);
    }

    const { from, to } = jakartaRange(fromKey, toKey);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
      return apiError("Rentang tanggal tidak valid.", 400);
    }

    const clauses: SQL[] = [
      gte(transactions.createdAt, from),
      lte(transactions.createdAt, to),
    ];
    if (branchId) clauses.push(eq(transactions.branchId, branchId));
    if (staffId) clauses.push(eq(transactions.staffId, staffId));

    const [rows, expenses] = await Promise.all([
      db
      .select({
        shiftId: transactions.shiftId,
        invoiceNumber: transactions.invoiceNumber,
        createdAt: transactions.createdAt,
        branchName: branches.name,
        staffName: users.name,
        paymentMethod: transactions.paymentMethod,
        total: transactions.total,
        cashReceived: transactions.cashReceived,
        changeAmount: transactions.changeAmount,
        note: transactions.note,
      })
      .from(transactions)
      .innerJoin(branches, eq(branches.id, transactions.branchId))
      .innerJoin(users, eq(users.id, transactions.staffId))
      .where(and(...clauses))
      .orderBy(desc(transactions.createdAt))
      .limit(10_001),
      getReportExpenses({ fromKey, toKey, branchId, staffId }),
    ]);
    if (rows.length > 10_000) {
      return apiError("Maksimal 10.000 transaksi per ekspor. Persempit rentang tanggal atau filter.", 400);
    }

    const header = [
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
      header.map(csvCell).join(","),
      ...entries.map((entry) => entry.cells.map(csvCell).join(",")),
      ["TOTAL", "", "", "", "", totalSales, "", "", "", "RINGKASAN",
        totalExpenses, totalSales - totalExpenses, ""].map(csvCell).join(","),
    ];

    const fileLabel = `${fromKey}_${toKey}`;
    return new Response(`\uFEFF${lines.join("\r\n")}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cibom-keuangan-${fileLabel}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return databaseError(error);
  }
}
