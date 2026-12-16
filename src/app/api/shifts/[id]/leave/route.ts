import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { leaveShift } from "@/services/shift-members";

export const POST = withRouteErrors(async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  return NextResponse.json(await leaveShift(shiftId, auth.user.id));
});
