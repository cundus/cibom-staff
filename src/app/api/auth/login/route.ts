import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, withRouteErrors } from "@/lib/api";
import { createSession, getCurrentUser } from "@/lib/auth";
import { homePathForRole } from "@/lib/permissions";
import { loginSchema } from "@/lib/validation";
import { authenticate } from "@/services/auth";
import { ServiceError } from "@/services/errors";
import {
  assertLoginAllowed,
  clearLoginFailures,
  clientIp,
  recordLoginFailure,
} from "@/services/login-throttle";

export const POST = withRouteErrors(async function POST(request: Request) {
  const parsed = loginSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return apiError("Isi email/username dan password.", 400);
  }

  const throttleKeys = { identifier: parsed.data.identifier, ip: clientIp(request) };

  try {
    await assertLoginAllowed(throttleKeys);
    const user = await authenticate(parsed.data.identifier, parsed.data.password);
    await clearLoginFailures(throttleKeys);
    await createSession(user, request);

    return NextResponse.json({
      user: { id: user.id, name: user.name, role: user.role },
      mustChangePassword: user.mustChangePassword,
      redirectTo: user.mustChangePassword
        ? "/ganti-password"
        : homePathForRole(user.role),
    });
  } catch (error) {
    // Hanya kredensial salah (401) yang dihitung; akun nonaktif (403) berarti
    // password-nya benar.
    if (error instanceof ServiceError && error.status === 401) {
      try {
        await recordLoginFailure(throttleKeys);
      } catch (recordError) {
        console.error("[CIBOM login-throttle]", recordError);
      }
    }
    return handleRouteError(error);
  }
});

export const GET = withRouteErrors(async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ user: null }, { status: 401 });
  return NextResponse.json({
    user: {
      id: user.id,
      name: user.name,
      role: user.role,
      mustChangePassword: user.mustChangePassword,
    },
  });
});
