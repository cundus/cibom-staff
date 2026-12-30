import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { notifyStaff } from "@/lib/notify-staff";
import { handoverCreateSchema } from "@/lib/validation";
import { handoverWrittenNotification } from "@/services/handover-notifications";
import { createHandover } from "@/services/handovers";
import { scheduleMoveNotification } from "@/services/schedules";

/** Catat dagangan yang dibawa staff dari dapur; ditulis staff atau dapur. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiAnyPermission([
    "shift:operate",
    "handover:manage",
  ]);
  if (auth.error) return auth.error;
  const parsed = handoverCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);

  const handover = await createHandover(parsed.data, auth.user);
  notifyStaff(() => handoverWrittenNotification(handover.id));
  notifyAdmins(auth.user, async () => scheduleMoveNotification(handover.move));
  return NextResponse.json({ handoverId: handover.id }, { status: 201 });
});
