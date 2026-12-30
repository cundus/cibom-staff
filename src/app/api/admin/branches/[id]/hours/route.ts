import { NextResponse } from "next/server";
import {
  apiError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { branchHoursSchema, isUuid } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateBranchHours } from "@/services/branches";

/** Atur jam operasional dan toleransi terlambat dari Jadwal cabang. */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("schedule:manage");
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Cabang tidak ditemukan.", 404);
  const parsed = branchHoursSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  await updateBranchHours(id, parsed.data, auth.user.id);
  refreshMasterData();
  return NextResponse.json({ ok: true });
});
