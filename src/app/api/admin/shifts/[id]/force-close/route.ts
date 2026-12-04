import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { forceCloseShiftSchema, isUuid } from "@/lib/validation";
import { forceCloseShift } from "@/services/shifts";

/** Tutup paksa shift OPEN oleh admin saat staff tidak bisa menutup sendiri (AUDIT F05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("reversal:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = forceCloseShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kas, stok, dan alasan tutup paksa.");
  }

  try {
    const shift = await forceCloseShift(id, admin.id, parsed.data);
    return NextResponse.json({ shift });
  } catch (error) {
    return handleRouteError(error);
  }
});
