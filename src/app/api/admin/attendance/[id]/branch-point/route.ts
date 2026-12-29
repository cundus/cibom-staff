import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { setBranchPoint } from "@/services/attendance";

/** Setujui lokasi sebuah absen sebagai titik cabangnya. */
export const POST = withRouteErrors(async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Absen tidak ditemukan.", 404);
  return NextResponse.json(await setBranchPoint(id, auth.user.id));
});
