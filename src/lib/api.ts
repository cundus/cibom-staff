import { NextResponse } from "next/server";
import type { z } from "zod";
import { ServiceError } from "@/services/errors";
import { fieldErrorsFrom } from "./validation";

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

export function databaseError(error: unknown) {
  console.error("[CIBOM API]", error);
  return apiError("Terjadi kendala di server. Coba lagi sebentar.", 500);
}

/** Ubah error dari service jadi respons: `ServiceError` → pesannya, lainnya → 500. */
export function handleRouteError(error: unknown) {
  if (error instanceof ServiceError) {
    return apiError(error.message, error.status, error.fields);
  }
  return databaseError(error);
}
