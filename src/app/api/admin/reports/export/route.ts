import { and, desc, eq, gte, lte, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { branches, transactions, users } from "@/db/schema";
import { apiError, databaseError } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { formatDateTime, jakartaDateKey, jakartaRange } from "@/lib/format";
import { isUuid } from "@/lib/validation";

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

    const rows = await db
      .select({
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
      .limit(10_000);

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
    ];

    const lines = [
      header.map(csvCell).join(","),
      ...rows.map((row) =>
        [
          row.invoiceNumber,
          formatDateTime(row.createdAt),
          row.branchName,
          row.staffName,
          row.paymentMethod,
          row.total,
          row.cashReceived,
          row.changeAmount,
          row.note ?? "",
        ]
          .map(csvCell)
          .join(","),
      ),
    ];

    const fileLabel = `${fromKey}_${toKey}`;
    return new Response(`\uFEFF${lines.join("\r\n")}`, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cibom-transaksi-${fileLabel}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return databaseError(error);
  }
}
