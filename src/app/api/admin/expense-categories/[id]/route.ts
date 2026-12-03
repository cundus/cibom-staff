import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { expenseCategoryUpdateSchema, isUuid } from "@/lib/validation";
import { updateExpenseCategory } from "@/services/expenses";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Kategori tidak ditemukan.", 404);
  const parsed = expenseCategoryUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data kategori.");

  try {
    const category = await updateExpenseCategory(id, parsed.data, admin.id);
    return NextResponse.json({ category });
  } catch (error) {
    return handleRouteError(error);
  }
});
