import { NextResponse } from "next/server";
import { apiError, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { MAX_PROOF_IMAGE_BYTES } from "@/lib/storage";
import { attendanceSchema, isUuid } from "@/lib/validation";
import { recordAttendance } from "@/services/attendance";
import { attendanceFlagNotification } from "@/services/attendance-notifications";

export const runtime = "nodejs";

/** Absen masuk/pulang milik staff yang login, dikirim sebagai multipart. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError("Data absen tidak terbaca. Coba lagi.", 400);
  }
  const { photo, ...values } = Object.fromEntries(form.entries());
  const parsed = attendanceSchema.safeParse(values);
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data absen.");
  }
  const file = photo instanceof File && photo.size > 0 ? photo : null;
  if (file && file.size > MAX_PROOF_IMAGE_BYTES) {
    return apiError("Ukuran foto maksimal 2 MB.", 400);
  }

  const saved = await recordAttendance(
    shiftId,
    auth.user.id,
    parsed.data,
    file
      ? {
          buffer: new Uint8Array(await file.arrayBuffer()),
          mimeType: file.type,
        }
      : null,
  );
  if (saved.isNew) {
    notifyAdmins(auth.user, () => attendanceFlagNotification(saved.id));
  }
  return NextResponse.json(
    { recordedAt: saved.recordedAt.toISOString() },
    { status: 201 },
  );
});
