import { NextResponse } from "next/server";
import { apiError, handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { resetStaffPassword } from "@/services/staff";

/** Reset password staff kembali ke 123456 (wajib ganti saat login berikutnya). */
export const POST = withRouteErrors(async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);

  try {
    const staff = await resetStaffPassword(id, {
      id: admin.id,
      role: admin.role,
      permissions: admin.permissions,
    });
    return NextResponse.json({ staff });
  } catch (error) {
    return handleRouteError(error);
  }
});
