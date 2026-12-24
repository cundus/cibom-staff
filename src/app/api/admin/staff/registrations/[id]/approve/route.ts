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
  isUuid,
  staffRegistrationApproveSchema,
} from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { approveStaffRegistration } from "@/services/staff-registrations";

/** Verifikasi pendaftar menjadi akun staff (password awal 123456). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pendaftaran tidak ditemukan.", 404);

  const parsed = staffRegistrationApproveSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data verifikasi.");
  }

  try {
    const result = await approveStaffRegistration(id, parsed.data, {
      id: admin.id,
      role: admin.role,
      permissions: admin.permissions,
    });
    refreshMasterData();
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
