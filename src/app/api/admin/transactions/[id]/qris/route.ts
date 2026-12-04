import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, qrisReviewSchema } from "@/lib/validation";
import { reviewQrisTransaction } from "@/services/sales";

/** Rekonsiliasi transaksi QRIS PENDING oleh admin (L12, AUDIT F03). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Transaksi tidak ditemukan.", 404);
  const parsed = qrisReviewSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa keputusan rekonsiliasi.");

  try {
    const transaction = await reviewQrisTransaction(id, admin.id, parsed.data);
    return NextResponse.json({ transaction });
  } catch (error) {
    return handleRouteError(error);
  }
});
