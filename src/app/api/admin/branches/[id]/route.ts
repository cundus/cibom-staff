import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { branchUpdateSchema, isUuid } from "@/lib/validation";
import { updateBranch } from "@/services/branches";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Cabang tidak ditemukan.", 404);
  const parsed = branchUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data cabang.");

  try {
    const branch = await updateBranch(id, parsed.data);
    return NextResponse.json({ branch });
  } catch (error) {
    return handleRouteError(error);
  }
}
