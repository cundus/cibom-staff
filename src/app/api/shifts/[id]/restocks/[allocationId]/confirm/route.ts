import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { isUuid, restockConfirmSchema } from "@/lib/validation";
import { allocationDiscrepancyNotification } from "@/services/admin-notifications";
import { confirmRestockAllocation } from "@/services/restock";

/** Staff mengonfirmasi terima kiriman restock (H05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string; allocationId: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id: shiftId, allocationId } = await context.params;
  if (!isUuid(shiftId) || !isUuid(allocationId)) {
    return apiError("Kiriman restock tidak ditemukan.", 404);
  }

  const parsed = restockConfirmSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa jumlah fisik yang diterima.");
  }

  try {
    const result = await confirmRestockAllocation(
      allocationId,
      parsed.data,
      auth.user.id,
    );
    notifyAdmins(auth.user, () =>
      allocationDiscrepancyNotification(allocationId),
    );
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
