import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { expenseCategoryUpdateSchema, isUuid } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateExpenseCategory } from "@/services/expenses";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Kategori tidak ditemukan.", 404);
  const parsed = expenseCategoryUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data kategori.");

  try {
    const category = await updateExpenseCategory(id, parsed.data, admin.id);
    refreshMasterData();
    return NextResponse.json({ category });
  } catch (error) {
    return handleRouteError(error);
  }
});
