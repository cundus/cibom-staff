import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { closeShiftSchema, isUuid } from "@/lib/validation";
import { outletRequestNotification } from "@/services/admin-notifications";
import { missingAttendanceNotification } from "@/services/attendance-notifications";
import { closeShift } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;
  const user = auth.user;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = closeShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa nominal kas dan catatan shift.");
  }

  try {
    const result = await closeShift(shiftId, user.id, parsed.data);
    if (parsed.data.outletRequest) {
      notifyAdmins(user, () => outletRequestNotification(shiftId));
    }
    notifyAdmins(user, () => missingAttendanceNotification(shiftId));
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
