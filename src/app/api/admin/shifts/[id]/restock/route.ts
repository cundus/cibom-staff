import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { notifyStaff } from "@/lib/notify-staff";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, restockSendSchema } from "@/lib/validation";
import { sendRestockAllocation } from "@/services/restock";
import { restockSentNotification } from "@/services/staff-notifications";

/** Admin mengirim alokasi restock ke shift OPEN (H05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);

  const parsed = restockSendSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa produk dan jumlah restock.");
  }

  try {
    const allocation = await sendRestockAllocation(
      shiftId,
      parsed.data,
      auth.user.id,
    );
    notifyStaff(() => restockSentNotification(allocation.id, auth.user.id));
    return NextResponse.json({ allocation }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
