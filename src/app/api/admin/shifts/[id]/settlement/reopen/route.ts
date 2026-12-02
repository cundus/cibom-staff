import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, settlementReopenSchema } from "@/lib/validation";
import { reopenSettlement } from "@/services/shifts";

/** Buka kembali setoran yang sudah diverifikasi untuk dikoreksi (R06). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = settlementReopenSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembukaan kembali setoran.");
  }

  try {
    const settlement = await reopenSettlement(id, admin.id, parsed.data);
    return NextResponse.json({ settlement });
  } catch (error) {
    return handleRouteError(error);
  }
});
