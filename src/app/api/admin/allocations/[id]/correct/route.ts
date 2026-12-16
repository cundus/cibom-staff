import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, stockAllocationCorrectSchema } from "@/lib/validation";
import { correctStockAllocation } from "@/services/allocations";

/** Koreksi item/jumlah pada alokasi stok yang sudah diterima (RECEIVED/RESOLVED). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Alokasi stok tidak ditemukan.", 404);

  const parsed = stockAllocationCorrectSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data koreksi alokasi stok.");
  }

  try {
    const allocation = await correctStockAllocation(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ allocation });
  } catch (error) {
    return handleRouteError(error);
  }
});
