import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, staffUpdateSchema } from "@/lib/validation";
import { updateStaff } from "@/services/staff";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);
  const parsed = staffUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data akun staff.");

  try {
    const staff = await updateStaff(id, parsed.data, admin.id);
    return NextResponse.json({ staff });
  } catch (error) {
    return handleRouteError(error);
  }
});
