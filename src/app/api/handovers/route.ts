import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { notifyStaff } from "@/lib/notify-staff";
import { handoverCreateSchema } from "@/lib/validation";
import { handoverWrittenNotification } from "@/services/handover-notifications";
import { createHandover } from "@/services/handovers";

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
  return NextResponse.json({ handoverId: handover.id }, { status: 201 });
});
