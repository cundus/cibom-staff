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
  staffRegistrationRejectSchema,
} from "@/lib/validation";
import { rejectStaffRegistration } from "@/services/staff-registrations";

/** Tolak pendaftaran karyawan dengan alasan. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Pendaftaran tidak ditemukan.", 404);

  const parsed = staffRegistrationRejectSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan penolakan.");
  }

  try {
    const registration = await rejectStaffRegistration(
      id,
      parsed.data.reason,
      {
        id: admin.id,
        role: admin.role,
        permissions: admin.permissions,
      },
    );
    return NextResponse.json({ registration });
  } catch (error) {
    return handleRouteError(error);
  }
});
