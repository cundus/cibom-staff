import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, stockAllocationCancelSchema } from "@/lib/validation";
import { cancelStockAllocation } from "@/services/allocations";

/** Batalkan alokasi yang masih PENDING (H03). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Alokasi stok tidak ditemukan.", 404);

  const parsed = stockAllocationCancelSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan.");
  }

  try {
    const allocation = await cancelStockAllocation(id, auth.user.id, parsed.data);
    return NextResponse.json({ allocation });
  } catch (error) {
    return handleRouteError(error);
  }
});
