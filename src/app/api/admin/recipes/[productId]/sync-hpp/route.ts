import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { syncProductHppFromRecipe } from "@/services/recipes";

export const POST = withRouteErrors(async function POST(
  _request: Request,
  context: { params: Promise<{ productId: string }> },
) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const { productId } = await context.params;
  if (!isUuid(productId)) return apiError("Produk tidak ditemukan.", 404);

  try {
    const result = await syncProductHppFromRecipe(productId, auth.user.id);
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
