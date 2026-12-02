import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { expenseReviewReopenSchema, isUuid } from "@/lib/validation";
import { reopenExpenseReview } from "@/services/expenses";

/** Buka kembali keputusan pengeluaran agar bisa direview ulang (R04). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pengeluaran tidak ditemukan.", 404);
  const parsed = expenseReviewReopenSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembukaan kembali.");
  }

  try {
    const expense = await reopenExpenseReview(id, admin.id, parsed.data);
    return NextResponse.json({ expense });
  } catch (error) {
    return handleRouteError(error);
  }
});
