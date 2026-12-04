import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { stockAllocationCreateSchema } from "@/lib/validation";
import { listAllocationsForAdmin } from "@/queries/allocations";
import { createStockAllocation } from "@/services/allocations";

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

/** Buat paket alokasi stok harian (Pintu 1 atau Pintu 2). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const parsed = stockAllocationCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data alokasi stok.");
  }

  try {
    const allocation = await createStockAllocation(parsed.data, auth.user.id);
    return NextResponse.json({ allocation }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
