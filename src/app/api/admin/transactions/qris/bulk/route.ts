import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { runBulkOperation } from "@/lib/bulk-approval";
import { bulkQrisReviewSchema } from "@/lib/validation";
import { reviewQrisTransaction, reviewQrisTransactions } from "@/services/sales";

/** Rekonsiliasi massal transaksi QRIS PENDING oleh admin (L12, AUDIT F03). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = bulkQrisReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa keputusan rekonsiliasi.");
  }

  const ids = [...new Set(parsed.data.ids)];
  const reviewed = await reviewQrisTransactions(ids, admin.id, parsed.data);
  const result = await runBulkOperation(
    ids,
    (id) => id,
    async (id) => {
      if (reviewed.has(id)) return;
      await reviewQrisTransaction(id, admin.id, {
        decision: parsed.data.decision,
        note: parsed.data.note,
        reference: undefined,
      });
    },
  );

  return NextResponse.json(result);
});
