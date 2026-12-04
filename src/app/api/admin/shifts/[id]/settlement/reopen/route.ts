import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, settlementReopenSchema } from "@/lib/validation";
import { reopenSettlement } from "@/services/shifts";

/** Buka kembali setoran yang sudah diverifikasi untuk dikoreksi (R06). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("reversal:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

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
