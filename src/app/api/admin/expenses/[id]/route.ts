import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { expenseReviewSchema, isUuid } from "@/lib/validation";
import { reviewExpense } from "@/services/expenses";

/** Setujui/tolak pengeluaran PENDING (AUDIT F01). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pengeluaran tidak ditemukan.", 404);
  const parsed = expenseReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa keputusan.");

  try {
    const expense = await reviewExpense(id, admin.id, parsed.data);
    return NextResponse.json({ expense });
  } catch (error) {
    return handleRouteError(error);
  }
});
