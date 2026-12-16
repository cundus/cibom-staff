import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { getPendingNavBadges } from "@/queries/nav-badges";

/** Angka merah menu terbaru; dipanggil berkala selama aplikasi terbuka. */
export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  return NextResponse.json({
    badges: await getPendingNavBadges(auth.user.role, auth.user.permissions),
  });
});
