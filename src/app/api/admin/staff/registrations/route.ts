import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { getStaffRegistrations } from "@/queries/staff-registrations";

/** Antrian & riwayat pendaftaran karyawan untuk Admin/Owner. */
export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;

  const registrations = await getStaffRegistrations();
  return NextResponse.json({ registrations });
});
