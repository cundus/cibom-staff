import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, rawMaterialStockSettingsSchema } from "@/lib/validation";
import { updateRawMaterialStockSettings } from "@/services/raw-materials";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Barang tidak ditemukan.", 404);

  const parsed = rawMaterialStockSettingsSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali pengaturan stok.");
  }

  try {
    const rawMaterial = await updateRawMaterialStockSettings(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ rawMaterial });
  } catch (error) {
    return handleRouteError(error);
  }
});
