import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { expenseReviewSchema, isUuid } from "@/lib/validation";
import { reviewExpense } from "@/services/expenses";

/** Setujui/tolak pengeluaran PENDING (AUDIT F01). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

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
