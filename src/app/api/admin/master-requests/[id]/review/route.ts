import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermissions } from "@/lib/auth";
import { isUuid, masterRequestReviewSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { reviewMasterRequest } from "@/services/master-requests";

/** Setujui (sekaligus buat master) atau tolak pengajuan master (H08). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermissions([
    "approvals:manage",
    "master:manage",
  ]);
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pengajuan master tidak ditemukan.", 404);

  const parsed = masterRequestReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa keputusan pengajuan master.");
  }

  try {
    const result = await reviewMasterRequest(id, parsed.data, auth.user.id);
    refreshMasterData();
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
