import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, qrisReviewReopenSchema } from "@/lib/validation";
import { reopenQrisReview } from "@/services/sales";

/** Buka kembali rekonsiliasi QRIS agar bisa dicocokkan ulang (R05). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("reversal:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Transaksi tidak ditemukan.", 404);
  const parsed = qrisReviewReopenSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembukaan kembali.");
  }

  try {
    const transaction = await reopenQrisReview(id, admin.id, parsed.data);
    return NextResponse.json({ transaction });
  } catch (error) {
    return handleRouteError(error);
  }
});
