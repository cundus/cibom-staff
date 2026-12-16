import { NextResponse } from "next/server";
import { apiError, validationError, withRouteErrors } from "@/lib/api";
import { employeeSubmitSchema } from "@/lib/employees";
import { MAX_PROOF_IMAGE_BYTES } from "@/lib/storage";
import { submitEmployee } from "@/services/employees";
import {
  assertEmployeeFormAllowed,
  clientIp,
  recordEmployeeFormAttempt,
} from "@/services/login-throttle";

export const runtime = "nodejs";

/** Form data karyawan publik (tanpa login), dibatasi per IP. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const ip = clientIp(request);
  await assertEmployeeFormAllowed(ip);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return apiError("Data tidak terbaca. Muat ulang halaman lalu coba lagi.", 400);
  }

  const { photo, ...values } = Object.fromEntries(form.entries());
  const parsed = employeeSubmitSchema.safeParse(values);
  if (!parsed.success) {
    return validationError(parsed.error, "Ada isian yang perlu diperbaiki.");
  }
  if (!(photo instanceof File) || photo.size === 0) {
    const message = "Foto diri wajib diisi";
    return apiError("Ada isian yang perlu diperbaiki.", 400, { photo: message });
  }
  if (photo.size > MAX_PROOF_IMAGE_BYTES) {
    const message = "Ukuran foto maksimal 2 MB";
    return apiError(message, 400, { photo: message });
  }

  await recordEmployeeFormAttempt(ip);
  await submitEmployee(parsed.data, {
    buffer: new Uint8Array(await photo.arrayBuffer()),
    mimeType: photo.type,
  });
  return NextResponse.json({ ok: true }, { status: 201 });
});
