import { NextResponse } from "next/server";
import { handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { openShiftSchema } from "@/lib/validation";
import { openShiftDiscrepancyNotifications } from "@/services/admin-notifications";
import { shiftUncheckedNotification } from "@/services/handover-notifications";
import { openShift } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;
  const user = auth.user;

  const parsed = openShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data buka shift.");
  }

  try {
    const shiftId = await openShift(user.id, parsed.data);
    const { allocationId, handoverId, extraItems, deliveries = [] } = parsed.data;
    notifyAdmins(user, () =>
      openShiftDiscrepancyNotifications(
        allocationId,
        deliveries.map((delivery) => delivery.requestId),
      ),
    );
    if (handoverId || extraItems) {
      notifyAdmins(user, () => shiftUncheckedNotification(shiftId));
    }
    return NextResponse.json({ shiftId }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
