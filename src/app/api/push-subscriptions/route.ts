import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { pushEndpointSchema, pushSubscriptionSchema } from "@/lib/validation";
import { vapidKeys } from "@/lib/web-push";
import {
  deletePushSubscription,
  savePushSubscription,
  syncPushSubscription,
} from "@/services/push-subscriptions";

const INVALID = "Browser ini belum didukung untuk notifikasi.";

/** Aktifkan notifikasi di perangkat ini. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const parsed = pushSubscriptionSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, INVALID);
  await savePushSubscription(auth.user.id, parsed.data);
  return NextResponse.json({ ok: true }, { status: 201 });
});

/** Cocokkan perangkat dengan akun yang sedang login (semua role). */
export const PATCH = withRouteErrors(async function PATCH(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const parsed = pushSubscriptionSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, INVALID);
  return NextResponse.json({
    active: await syncPushSubscription(auth.user, parsed.data),
    publicKey: vapidKeys().publicKey,
  });
});

/** Matikan notifikasi di perangkat ini. */
export const DELETE = withRouteErrors(async function DELETE(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const parsed = pushEndpointSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, INVALID);
  await deletePushSubscription(parsed.data.endpoint);
  return NextResponse.json({ ok: true });
});
