import { NextResponse } from "next/server";
import { withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { listAllocationsForAdmin } from "@/queries/allocations";

const STATUSES = [
  "PENDING",
  "RECEIVED",
  "DISCREPANCY",
  "RESOLVED",
  "CANCELLED",
] as const;

type AllocationStatusParam = (typeof STATUSES)[number];

function isStatus(value: string | null): value is AllocationStatusParam {
  return value !== null && (STATUSES as readonly string[]).includes(value);
}

/** Daftar alokasi stok harian untuk admin (H03/H04). */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date");
  const statusParam = url.searchParams.get("status");
  const branchId = url.searchParams.get("branchId") ?? undefined;
  const staffId = url.searchParams.get("staffId") ?? undefined;

  const allocations = await listAllocationsForAdmin({
    date:
      dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)
        ? dateParam
        : undefined,
    status: isStatus(statusParam) ? statusParam : undefined,
    branchId: branchId || undefined,
    staffId: staffId || undefined,
  });

  return NextResponse.json({ allocations });
});
