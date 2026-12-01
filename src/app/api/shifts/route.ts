import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { openShiftSchema } from "@/lib/validation";
import { openShift } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya akun staff yang dapat membuka shift.", 403);
  }

  const parsed = openShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data buka shift.");
  }

  try {
    const shiftId = await openShift(user.id, parsed.data);
    return NextResponse.json({ shiftId }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
