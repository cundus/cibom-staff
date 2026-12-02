import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, shiftCancelSchema } from "@/lib/validation";
import { cancelShift } from "@/services/shifts";

/** Batalkan shift yang salah dibuka sebelum ada transaksi/pengeluaran (R08). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = shiftCancelSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan.");
  }

  try {
    const shift = await cancelShift(id, admin.id, parsed.data);
    return NextResponse.json({ shift });
  } catch (error) {
    return handleRouteError(error);
  }
});
