import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shiftExpenses, shifts, transactionItems, transactions } from "@/db/schema";
import { apiError, databaseError, readJson } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { closeShiftSchema, fieldErrorsFrom, isUuid } from "@/lib/validation";
import { calculateExpectedCash } from "@/lib/shift-cash";
import { sql } from "drizzle-orm";

class CloseError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya staff pemilik shift yang dapat menutup shift.", 403);
  }

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) {
    return apiError("Shift tidak ditemukan.", 404);
  }
  const parsed = closeShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa nominal kas dan catatan shift.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [shift] = await tx
        .select({
          id: shifts.id,
          openingCash: shifts.openingCash,
        })
        .from(shifts)
        .where(
          and(
            eq(shifts.id, shiftId),
            eq(shifts.staffId, user.id),
            eq(shifts.status, "OPEN"),
          ),
        )
        .for("update")
        .limit(1);

      if (!shift) {
        throw new CloseError(
          "Shift tidak ditemukan atau sudah ditutup sebelumnya.",
          409,
        );
      }

      const [sales] = await tx
        .select({
          totalSales:
            sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
              Number,
            ),
          totalCashSales:
            sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'CASH' then ${transactions.total} else 0 end), 0)`.mapWith(
              Number,
            ),
          totalQrisSales:
            sql<number>`coalesce(sum(case when ${transactions.paymentMethod} = 'QRIS' then ${transactions.total} else 0 end), 0)`.mapWith(
              Number,
            ),
          totalTransactions: sql<number>`count(*)`.mapWith(Number),
        })
        .from(transactions)
        .where(eq(transactions.shiftId, shiftId));

      const [items] = await tx
        .select({
          totalItemsSold:
            sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
              Number,
            ),
        })
        .from(transactionItems)
        .innerJoin(
          transactions,
          eq(transactions.id, transactionItems.transactionId),
        )
        .where(eq(transactions.shiftId, shiftId));

      const [expenses] = await tx
        .select({
          totalExpenses:
            sql<number>`coalesce(sum(${shiftExpenses.amount}), 0)`.mapWith(Number),
        })
        .from(shiftExpenses)
        .where(eq(shiftExpenses.shiftId, shiftId));
      const totalExpenses = expenses?.totalExpenses ?? 0;
      const expectedCash = calculateExpectedCash(
        shift.openingCash,
        sales?.totalCashSales ?? 0,
        totalExpenses,
      );
      const cashDifference = parsed.data.closingCash - expectedCash;

      const [updated] = await tx
        .update(shifts)
        .set({
          status: "CLOSED",
          closedAt: new Date(),
          closingCash: parsed.data.closingCash,
          expectedCash,
          cashDifference,
          totalSales: sales?.totalSales ?? 0,
          totalCashSales: sales?.totalCashSales ?? 0,
          totalQrisSales: sales?.totalQrisSales ?? 0,
          totalTransactions: sales?.totalTransactions ?? 0,
          totalItemsSold: items?.totalItemsSold ?? 0,
          notes: parsed.data.notes || null,
        })
        .where(and(eq(shifts.id, shiftId), eq(shifts.status, "OPEN")))
        .returning({ id: shifts.id });

      if (!updated) {
        throw new CloseError("Shift baru saja ditutup. Muat ulang halaman.", 409);
      }

      return {
        shiftId,
        totalExpenses,
        totalSales: sales?.totalSales ?? 0,
        expectedCash,
        closingCash: parsed.data.closingCash,
        cashDifference,
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    if (error instanceof CloseError) {
      return apiError(error.message, error.status);
    }
    return databaseError(error);
  }
}
