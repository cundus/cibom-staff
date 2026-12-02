import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid, qrisReviewReopenSchema } from "@/lib/validation";
import { reopenQrisReview } from "@/services/sales";

/** Buka kembali rekonsiliasi QRIS agar bisa dicocokkan ulang (R05). */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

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
