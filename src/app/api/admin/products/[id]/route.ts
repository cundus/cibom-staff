import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, productUpdateSchema } from "@/lib/validation";
import { updateProduct } from "@/services/products";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Produk tidak ditemukan.", 404);
  const parsed = productUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data produk.");

  try {
    const product = await updateProduct(id, parsed.data, admin.id);
    return NextResponse.json({ product });
  } catch (error) {
    return handleRouteError(error);
  }
});
