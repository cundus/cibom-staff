import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { branchUpdateSchema, isUuid } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateBranch } from "@/services/branches";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Cabang tidak ditemukan.", 404);
  const parsed = branchUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data cabang.");

  try {
    const branch = await updateBranch(id, parsed.data, admin.id);
    refreshMasterData();
    return NextResponse.json({ branch });
  } catch (error) {
    return handleRouteError(error);
  }
});
