import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { scheduleCreateSchema } from "@/lib/validation";
import { createSchedule } from "@/services/schedules";

/** Atur cabang tetap, perubahan sementara, atau libur satu orang. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("schedule:manage");
  if (auth.error) return auth.error;
  const parsed = scheduleCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  const schedule = await createSchedule(parsed.data, auth.user.id);
  return NextResponse.json({ schedule }, { status: 201 });
});
