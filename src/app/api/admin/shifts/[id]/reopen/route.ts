import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, shiftReopenSchema } from "@/lib/validation";
import { reopenShift } from "@/services/shifts";

/** Buka kembali shift tutup untuk koreksi sebelum setoran diverifikasi (R03). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("reversal:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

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
