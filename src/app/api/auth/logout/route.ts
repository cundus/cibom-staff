import { NextResponse } from "next/server";
import { readJson, withRouteErrors } from "@/lib/api";
import { deleteSession } from "@/lib/auth";
import { pushEndpointSchema } from "@/lib/validation";
import { deletePushSubscription } from "@/services/push-subscriptions";

/** Keluar, sekaligus menghentikan notifikasi bila perangkat ini memakainya. */
export const POST = withRouteErrors(async function POST(request: Request) {
  await deleteSession();
  const parsed = pushEndpointSchema.safeParse(await readJson(request));
  if (parsed.success) {
    try {
      await deletePushSubscription(parsed.data.endpoint);
    } catch (error) {
      // Logout tetap berhasil; perangkat juga melepas langganannya sendiri.
      console.error("[CIBOM notifikasi]", error);
    }
  }
  return NextResponse.json({ ok: true });
});
