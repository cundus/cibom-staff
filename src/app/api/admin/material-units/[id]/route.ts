import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { isUuid, materialUnitUpdateSchema } from "@/lib/validation";
import { setMaterialUnitActive } from "@/services/material-units";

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
  if (!isUuid(id)) return apiError("Satuan tidak ditemukan.", 404);

  const parsed = materialUnitUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali status satuan.");
  }

  try {
    const unit = await setMaterialUnitActive(id, parsed.data, auth.user.id);
    return NextResponse.json({ unit });
  } catch (error) {
    return handleRouteError(error);
  }
});
