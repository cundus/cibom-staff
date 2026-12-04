import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { getPreviousAllocationForCopy } from "@/queries/allocations";

/**
 * Alokasi terakhir sebelum tanggal yang dipilih, untuk tombol
 * "Salin dari kemarin" di form buat alokasi (H04).
 */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return apiError("Tanggal alokasi tidak valid.", 400);
  }

  const branchId = url.searchParams.get("branchId") || undefined;
  const staffId = url.searchParams.get("staffId") || undefined;

  const allocation = await getPreviousAllocationForCopy(date, {
    branchId,
    staffId,
  });
  return NextResponse.json({ allocation });
});
