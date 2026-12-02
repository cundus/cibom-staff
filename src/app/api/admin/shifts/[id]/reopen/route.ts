import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, shiftReopenSchema } from "@/lib/validation";
import { reopenShift } from "@/services/shifts";

/** Buka kembali shift tutup untuk koreksi sebelum setoran diverifikasi (R03). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = shiftReopenSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa alasan pembukaan kembali.");

  try {
    const shift = await reopenShift(id, admin.id, parsed.data);
    return NextResponse.json({ shift });
  } catch (error) {
    return handleRouteError(error);
  }
});
