import { NextResponse } from "next/server";
import { handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { listActiveBusinessUnits } from "@/queries/business-units";

/** Unit usaha aktif untuk form pengajuan master oleh staff. */
export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  try {
    const businessUnits = await listActiveBusinessUnits();
    return NextResponse.json({ businessUnits });
  } catch (error) {
    return handleRouteError(error);
  }
});
