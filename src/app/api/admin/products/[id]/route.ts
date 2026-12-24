import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, productUpdateSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateProduct } from "@/services/products";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Produk tidak ditemukan.", 404);
  const parsed = productUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data produk.");

  try {
    const product = await updateProduct(id, parsed.data, admin.id);
    refreshMasterData();
    return NextResponse.json({ product });
  } catch (error) {
    return handleRouteError(error);
  }
});
