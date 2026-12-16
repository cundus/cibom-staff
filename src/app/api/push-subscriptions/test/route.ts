import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { pushEndpointSchema } from "@/lib/validation";
import { sendTestPush } from "@/services/push-subscriptions";

/** Kirim notifikasi percobaan ke perangkat yang memintanya. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const parsed = pushEndpointSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Notifikasi belum aktif.");
  }
  await sendTestPush(auth.user.id, parsed.data.endpoint);
  return NextResponse.json({ ok: true });
});
