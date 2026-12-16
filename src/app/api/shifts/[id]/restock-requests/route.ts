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
import { isUuid, restockRequestCreateSchema } from "@/lib/validation";
import { restockRequestNotification } from "@/services/admin-notifications";
import { createRestockRequest } from "@/services/restock";

/** Staff meminta restock untuk shift OPEN miliknya (H05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);

  const parsed = restockRequestCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa produk dan jumlah restock.");
  }

  try {
    const restockRequest = await createRestockRequest(
      shiftId,
      parsed.data,
      auth.user.id,
    );
    notifyAdmins(auth.user, () =>
      restockRequestNotification(restockRequest.id),
    );
    return NextResponse.json({ restockRequest }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
