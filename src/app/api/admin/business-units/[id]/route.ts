import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { businessUnitUpdateSchema, isUuid } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateBusinessUnit } from "@/services/business-units";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) {
    return apiError("Unit usaha tidak ditemukan.", 404);
  }

  const parsed = businessUnitUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(
      parsed.error,
      "Periksa kembali perubahan unit usaha.",
    );
  }

  try {
    const businessUnit = await updateBusinessUnit(
      id,
      parsed.data,
      auth.user.id,
    );
    refreshMasterData();
    return NextResponse.json({ businessUnit });
  } catch (error) {
    return handleRouteError(error);
  }
});
