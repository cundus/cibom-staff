import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { runBulkOperation } from "@/lib/bulk-approval";
import { bulkExpenseReviewSchema } from "@/lib/validation";
import { reviewExpense, reviewExpenses } from "@/services/expenses";

/** Setujui/tolak beberapa pengeluaran PENDING sekaligus (AUDIT F01). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = bulkExpenseReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa keputusan.");

  const ids = [...new Set(parsed.data.ids)];
  const options = { blockOverCash: parsed.data.decision === "APPROVED" };
  const reviewed = await reviewExpenses(ids, admin.id, parsed.data, options);
  const result = await runBulkOperation(
    ids,
    (id) => id,
    async (id) => {
      if (reviewed.has(id)) return;
      await reviewExpense(
        id,
        admin.id,
        { decision: parsed.data.decision, note: parsed.data.note },
        options,
      );
    },
  );

  return NextResponse.json(result);
});
