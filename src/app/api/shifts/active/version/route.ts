import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { getActiveShiftVersion } from "@/queries/shifts";

/** Penanda isi shift yang sedang dijaga; dicek berkala oleh layar kasir. */
export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;
  return NextResponse.json(
    { version: await getActiveShiftVersion(auth.user.id) },
    { headers: { "Cache-Control": "no-store" } },
  );
});
