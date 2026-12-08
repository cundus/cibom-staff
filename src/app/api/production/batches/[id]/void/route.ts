import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isUuid, productionBatchVoidSchema } from "@/lib/validation";
import { voidProductionBatch } from "@/services/production-batches";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Batch produksi tidak ditemukan.", 404);

  const parsed = productionBatchVoidSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan batch.");
  }

  try {
    const batch = await voidProductionBatch(id, parsed.data, auth.user.id);
    const canViewCosts = hasPermission(
      auth.user.role,
      "product_hpp:view",
      auth.user.permissions,
    );
    return NextResponse.json({
      batch: canViewCosts
        ? batch
        : { ...batch, totalMaterialCost: null, unitHpp: null },
    });
  } catch (error) {
    return handleRouteError(error);
  }
});
