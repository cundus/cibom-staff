import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, paymentMethodUpdateSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updatePaymentMethod } from "@/services/payment-methods";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) {
    return apiError("Metode pembayaran tidak ditemukan.", 404);
  }

  const parsed = paymentMethodUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(
      parsed.error,
      "Periksa kembali perubahan metode pembayaran.",
    );
  }

  try {
    const method = await updatePaymentMethod(id, parsed.data, auth.user.id);
    refreshMasterData();
    return NextResponse.json({ method });
  } catch (error) {
    return handleRouteError(error);
  }
});
