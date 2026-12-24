import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermissions } from "@/lib/auth";
import { runBulkOperation } from "@/lib/bulk-approval";
import { bulkMasterRequestReviewSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { reviewMasterRequest } from "@/services/master-requests";

/** Setujui/tolak beberapa pengajuan master sekaligus (H08). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermissions([
    "approvals:manage",
    "master:manage",
  ]);
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = bulkMasterRequestReviewSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa keputusan pengajuan master.");
  }

  const ids = [...new Set(parsed.data.ids)];
  const result = await runBulkOperation(
    ids,
    (id) => id,
    async (id) => {
      await reviewMasterRequest(
        id,
        { decision: parsed.data.decision, note: parsed.data.note },
        admin.id,
      );
    },
  );

  refreshMasterData();

  return NextResponse.json(result);
});
