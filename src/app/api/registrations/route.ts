import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { staffRegistrationCreateSchema } from "@/lib/validation";
import {
  assertRegistrationAllowed,
  clientIp,
  recordRegistrationAttempt,
} from "@/services/login-throttle";
import { submitStaffRegistration } from "@/services/staff-registrations";

/** Pendaftaran karyawan publik (tanpa login) dengan batas percobaan per IP. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const ip = clientIp(request);
  await assertRegistrationAllowed(ip);

  const parsed = staffRegistrationCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data pendaftaran.");
  }

  try {
    const registration = await submitStaffRegistration(parsed.data);
    try {
      await recordRegistrationAttempt(ip);
    } catch (throttleError) {
      console.error("[CIBOM registration-throttle]", throttleError);
    }
    return NextResponse.json({ registration }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
