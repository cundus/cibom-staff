import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { getProofObject, isSafeProofKey } from "@/lib/storage";

export const runtime = "nodejs";

/**
 * Akses foto bukti privat. Wajib login, key divalidasi ketat (path traversal →
 * `400`), dan objek yang tidak ada dibalas `404`.
 */
export const GET = withRouteErrors(async function GET(
  _request: Request,
  context: { params: Promise<{ key: string[] }> },
) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const { key: segments } = await context.params;
  const key = Array.isArray(segments) ? segments.join("/") : "";
  if (!isSafeProofKey(key)) {
    return apiError("Kunci berkas foto tidak valid.", 400);
  }

  // Foto nota belanja termasuk data inventori; butuh akses lihat inventori.
  // Folder QRIS/pengeluaran tetap mengikuti aturan lama (cukup login).
  if (
    key.startsWith("purchases/") &&
    !hasPermission(auth.user.role, "inventory:view", auth.user.permissions)
  ) {
    return apiError("Anda tidak memiliki izin melihat foto nota belanja.", 403);
  }

  const isEmployeePhoto = key.startsWith("employees/");
  if (isEmployeePhoto && auth.user.role !== "OWNER") {
    return apiError("Anda tidak memiliki izin melihat foto karyawan.", 403);
  }

  // Foto absen adalah foto wajah; hanya untuk pemegang akses laporan.
  const isAttendancePhoto = key.startsWith("attendance/");
  if (
    isAttendancePhoto &&
    !hasPermission(auth.user.role, "reports:view", auth.user.permissions)
  ) {
    return apiError("Anda tidak memiliki izin melihat foto absen.", 403);
  }

  const object = await getProofObject(key);
  if (!object) {
    return apiError("Foto bukti tidak ditemukan.", 404);
  }

  return new Response(new Uint8Array(object.buffer), {
    status: 200,
    headers: {
      "Content-Type": object.mimeType,
      "Content-Length": String(object.size),
      "Cache-Control": isEmployeePhoto || isAttendancePhoto
        ? "private, no-store"
        : "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
