import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { getAvailableAllocationsForStaff } from "@/queries/allocations";

/**
 * Paket alokasi PENDING hari ini untuk staff yang sedang membuka shift.
 * Respons tidak memuat `unitHpp` agar HPP tidak bocor ke role staff.
 */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date");
  const date =
    dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
      ? dateParam
      : jakartaDateKey();

  const allocations = await getAvailableAllocationsForStaff(
    auth.user.id,
    date,
  );
  return NextResponse.json({ allocations });
});
