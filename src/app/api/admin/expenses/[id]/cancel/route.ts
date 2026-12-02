import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { expenseCancelSchema, isUuid } from "@/lib/validation";
import { cancelExpense } from "@/services/expenses";

/** Batalkan pengeluaran PENDING (admin boleh milik siapa pun) (R07). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pengeluaran tidak ditemukan.", 404);
  const parsed = expenseCancelSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan.");
  }

  try {
    const expense = await cancelExpense(id, user, parsed.data);
    return NextResponse.json({ expense });
  } catch (error) {
    return handleRouteError(error);
  }
});
