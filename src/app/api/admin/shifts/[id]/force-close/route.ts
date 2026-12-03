import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { forceCloseShiftSchema, isUuid } from "@/lib/validation";
import { forceCloseShift } from "@/services/shifts";

/** Tutup paksa shift OPEN oleh admin saat staff tidak bisa menutup sendiri (AUDIT F05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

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
