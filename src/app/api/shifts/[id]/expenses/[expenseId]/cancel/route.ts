import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { expenseCancelSchema, isUuid } from "@/lib/validation";
import { cancelExpense } from "@/services/expenses";

/** Staff membatalkan pengeluaran PENDING miliknya sendiri (R07). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; expenseId: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;
  const user = auth.user;

  const { id, expenseId } = await context.params;
  if (!isUuid(id) || !isUuid(expenseId)) {
    return apiError("Pengeluaran tidak ditemukan.", 404);
  }
  const parsed = expenseCancelSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan.");
  }

  try {
    const expense = await cancelExpense(expenseId, user, parsed.data);
    return NextResponse.json({ expense });
  } catch (error) {
    return handleRouteError(error);
  }
});
