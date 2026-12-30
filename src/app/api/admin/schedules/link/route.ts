import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { scheduleLinkSchema } from "@/lib/validation";
import { linkSchedulePerson } from "@/services/schedules";

/** Tautkan nama yang diketik di jadwal ke akun aplikasinya. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("schedule:manage");
  if (auth.error) return auth.error;
  const parsed = scheduleLinkSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  await linkSchedulePerson(parsed.data, auth.user.id);
  return NextResponse.json({ ok: true });
});
