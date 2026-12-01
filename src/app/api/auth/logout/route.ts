import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { deleteSession } from "@/lib/auth";

export const POST = withRouteErrors(async function POST() {
  await deleteSession();
  return NextResponse.json({ ok: true });
});
