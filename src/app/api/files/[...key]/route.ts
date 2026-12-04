import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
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

  const object = await getProofObject(key);
  if (!object) {
    return apiError("Foto bukti tidak ditemukan.", 404);
  }

  return new Response(new Uint8Array(object.buffer), {
    status: 200,
    headers: {
      "Content-Type": object.mimeType,
      "Content-Length": String(object.size),
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
