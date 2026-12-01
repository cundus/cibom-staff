import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, shiftExpenseSchema } from "@/lib/validation";
import { addShiftExpense } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(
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
    const expense = await addShiftExpense(shiftId, user.id, parsed.data);
    return NextResponse.json({ expense }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
