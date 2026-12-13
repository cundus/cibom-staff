import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { createSession, getCurrentUser } from "@/lib/auth";
import { homePathForRole } from "@/lib/permissions";
import { changePasswordSchema } from "@/lib/validation";
import { changeOwnPassword } from "@/services/staff";

/**
 * Ganti password mandiri. Memakai `getCurrentUser` (bukan guard permission) agar
 * tetap dapat dipakai saat `mustChangePassword` aktif; sesi baru dibuat dengan
 * `sessionVersion` terbaru supaya sesi lama langsung tidak berlaku.
 */
export const POST = withRouteErrors(async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  const parsed = changePasswordSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data password.");
  }

  try {
    const updated = await changeOwnPassword(
      user.id,
      parsed.data.newPassword,
    );
    await createSession(
      { id: updated.id, sessionVersion: updated.sessionVersion },
      request,
    );
    return NextResponse.json({
      ok: true,
      redirectTo: homePathForRole(updated.role),
    });
  } catch (error) {
    return handleRouteError(error);
  }
});
