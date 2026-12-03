import { NextResponse } from "next/server";
import type { z } from "zod";
import { ServiceError } from "@/services/errors";
import { fieldErrorsFrom, idempotencyKeySchema } from "./validation";

export function apiError(
  message: string,
  status = 400,
  fields?: Record<string, string>,
) {
  return NextResponse.json({ error: message, fields }, { status });
}

export function validationError(
  error: z.ZodError,
  message = "Periksa kembali data yang diisi.",
) {
  return apiError(message, 400, fieldErrorsFrom(error));
}

export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

/**
 * Baca kunci idempotensi dari header `Idempotency-Key`, atau dari body bila
 * header tidak dikirim. `null` berarti klien lama tidak memakai idempotensi.
 * Nilai yang ada tetapi tidak valid ditolak sebagai 400 lewat `ServiceError`.
 */
export function readIdempotencyKey(
  request: Request,
  bodyKey?: string | null,
): string | null {
  const raw =
    request.headers.get("idempotency-key")?.trim() ||
    bodyKey?.trim() ||
    null;
  if (!raw) return null;

  const parsed = idempotencyKeySchema.safeParse(raw);
  if (!parsed.success) {
    throw new ServiceError(
      parsed.error.issues[0]?.message ?? "Kunci idempotensi tidak valid.",
      400,
    );
  }
  return parsed.data;
}

export function databaseError(error: unknown) {
  console.error("[CIBOM API]", error);
  return apiError("Terjadi kendala di server. Coba lagi sebentar.", 500);
}

/**
 * Bungkus route handler supaya error yang lolos dari mana pun (mis. DB mati
 * saat `getApiUser()`) tetap dibalas JSON lewat {@link handleRouteError},
 * bukan halaman error bawaan framework.
 */
export function withRouteErrors<Args extends unknown[]>(
  handler: (...args: Args) => Promise<Response>,
) {
  return async (...args: Args): Promise<Response> => {
    try {
      return await handler(...args);
    } catch (error) {
      return handleRouteError(error);
    }
  };
}

/** Ubah error dari service jadi respons: `ServiceError` → pesannya, lainnya → 500. */
export function handleRouteError(error: unknown) {
  if (error instanceof ServiceError) {
    return apiError(error.message, error.status, error.fields);
  }
  return databaseError(error);
}
