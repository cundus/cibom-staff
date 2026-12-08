import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, rawMaterialAdjustSchema } from "@/lib/validation";
import { adjustRawMaterialStock } from "@/services/raw-materials";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Bahan baku tidak ditemukan.", 404);

  const parsed = rawMaterialAdjustSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data stock opname.");
  }

  try {
    const rawMaterial = await adjustRawMaterialStock(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ rawMaterial });
  } catch (error) {
    return handleRouteError(error);
  }
});
