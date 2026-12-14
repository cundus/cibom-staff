import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { isUuid, rawMaterialUpdateSchema } from "@/lib/validation";
import { updateRawMaterial } from "@/services/raw-materials";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiAnyPermission([
    "inventory:manage",
    "inventory:master",
  ]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Bahan baku tidak ditemukan.", 404);

  const parsed = rawMaterialUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data bahan baku.");
  }

  try {
    const rawMaterial = await updateRawMaterial(id, parsed.data, auth.user.id);
    return NextResponse.json({ rawMaterial });
  } catch (error) {
    return handleRouteError(error);
  }
});
