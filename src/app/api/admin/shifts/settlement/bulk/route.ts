import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { runBulkOperation } from "@/lib/bulk-approval";
import { bulkSettlementReviewSchema } from "@/lib/validation";
import { verifyShiftSettlement } from "@/services/shifts";

/** Verifikasi setoran kas aktual beberapa shift sekaligus, khusus yang pas (L13, AUDIT F04). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = bulkSettlementReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa nominal setoran.");
  }

  const items = [
    ...new Map(
      parsed.data.items.map((item) => [item.shiftId, item] as const),
    ).values(),
  ];
  const result = await runBulkOperation(
    items,
    (item) => item.shiftId,
    async (item) => {
      await verifyShiftSettlement(
        item.shiftId,
        admin.id,
        {
          actualSettlement: item.actualSettlement,
          receivedDate: parsed.data.receivedDate,
          note: parsed.data.note,
          returnToKitchen: true,
        },
        { requireExact: true },
      );
    },
  );

  return NextResponse.json(result);
});
