import { NextResponse } from "next/server";
import { apiError, handleRouteError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { revokeStaffSessions } from "@/services/staff";

/** Keluarkan staff dari semua perangkat (batalkan semua sesi aktifnya). */
export const DELETE = withRouteErrors(async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);

  try {
    await revokeStaffSessions(id, admin.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
});
