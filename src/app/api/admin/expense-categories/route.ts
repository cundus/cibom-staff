import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { expenseCategorySchema } from "@/lib/validation";
import { createExpenseCategory } from "@/services/expenses";

export const POST = withRouteErrors(async function POST(request: Request) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const parsed = expenseCategorySchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data kategori.");

  try {
    const category = await createExpenseCategory(parsed.data, admin.id);
    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
