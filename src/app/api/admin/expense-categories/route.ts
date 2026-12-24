import { NextResponse } from "next/server";
import { handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { expenseCategorySchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { createExpenseCategory } from "@/services/expenses";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = expenseCategorySchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data kategori.");

  try {
    const category = await createExpenseCategory(parsed.data, admin.id);
    refreshMasterData();
    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
