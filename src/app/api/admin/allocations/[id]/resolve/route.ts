import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, stockAllocationResolveSchema } from "@/lib/validation";
import { resolveAllocationDiscrepancy } from "@/services/allocations";

/** Setujui angka staff atau pertahankan angka admin atas laporan selisih. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Alokasi stok tidak ditemukan.", 404);

  const parsed = stockAllocationResolveSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa keputusan resolusi selisih.");
  }

  try {
    const allocation = await resolveAllocationDiscrepancy(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ allocation });
  } catch (error) {
    return handleRouteError(error);
  }
});
