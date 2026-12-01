import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { closeShiftSchema, isUuid } from "@/lib/validation";
import { closeShift } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya staff pemilik shift yang dapat menutup shift.", 403);
  }

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = closeShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa nominal kas dan catatan shift.");
  }

  try {
    return NextResponse.json(await closeShift(shiftId, user.id, parsed.data));
  } catch (error) {
    return handleRouteError(error);
  }
});
