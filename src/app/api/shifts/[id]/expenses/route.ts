import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shiftExpenses, shifts } from "@/db/schema";
import { apiError, databaseError, readJson, validationError } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, shiftExpenseSchema } from "@/lib/validation";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya staff pemilik shift yang dapat mencatat pengeluaran.", 403);
  }
  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = shiftExpenseSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);

  try {
    const expense = await db.transaction(async (tx) => {
      // Use the same shift lock as sales and closing to prevent late expenses.
      const [shift] = await tx
        .select({ id: shifts.id })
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
      if (!shift) return null;
      const [created] = await tx
        .insert(shiftExpenses)
        .values({ shiftId, ...parsed.data })
        .returning();
      return { ...created, createdAt: created.createdAt.toISOString() };
    });
    if (!expense) return apiError("Shift tidak ditemukan atau sudah ditutup.", 409);
    return NextResponse.json({ expense }, { status: 201 });
  } catch (error) {
    return databaseError(error);
  }
}
