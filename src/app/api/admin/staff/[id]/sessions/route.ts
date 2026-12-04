import { NextResponse } from "next/server";
import { apiError, handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { revokeStaffSessions } from "@/services/staff";

/** Keluarkan staff dari semua perangkat (batalkan semua sesi aktifnya). */
export const DELETE = withRouteErrors(async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);

  try {
    await revokeStaffSessions(id, {
      id: admin.id,
      role: admin.role,
      permissions: admin.permissions,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return handleRouteError(error);
  }
});
