import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, stockAllocationOverrideSchema } from "@/lib/validation";
import { getAllocationDetail } from "@/queries/allocations";
import { overrideStockAllocation } from "@/services/allocations";

/** Detail alokasi (termasuk HPP; khusus admin). */
export const GET = withRouteErrors(async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Alokasi stok tidak ditemukan.", 404);

  const allocation = await getAllocationDetail(id);
  if (!allocation) return apiError("Alokasi stok tidak ditemukan.", 404);
  return NextResponse.json({ allocation });
});

/** Override cabang/staff/daftar item selama alokasi masih PENDING. */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Alokasi stok tidak ditemukan.", 404);

  const parsed = stockAllocationOverrideSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data alokasi stok.");
  }

  try {
    const allocation = await overrideStockAllocation(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ allocation });
  } catch (error) {
    return handleRouteError(error);
  }
});
