import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, staffUpdateSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { updateStaff } from "@/services/staff";

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Akun staff tidak ditemukan.", 404);
  const parsed = staffUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data akun staff.");

  try {
    const staff = await updateStaff(id, parsed.data, {
      id: admin.id,
      role: admin.role,
      permissions: admin.permissions,
    });
    refreshMasterData();
    return NextResponse.json({ staff });
  } catch (error) {
    return handleRouteError(error);
  }
});
