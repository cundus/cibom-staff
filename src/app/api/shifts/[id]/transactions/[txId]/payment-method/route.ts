import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import {
  changeSalePaymentMethodSchema,
  isUuid,
} from "@/lib/validation";
import { changeSalePaymentMethod } from "@/services/sales";

/**
 * Staff pemilik shift mengoreksi metode bayar transaksi dalam jendela 15 menit
 * (H06). Validasi arah & pagar waktu ditegakkan ulang di service.
 */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string; txId: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id: shiftId, txId } = await context.params;
  if (!isUuid(shiftId) || !isUuid(txId)) {
    return apiError("Transaksi tidak ditemukan.", 404);
  }

  const parsed = changeSalePaymentMethodSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data koreksi.");
  }

  try {
    const result = await changeSalePaymentMethod(
      shiftId,
      txId,
      auth.user.id,
      parsed.data,
    );
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
