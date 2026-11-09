import { NextResponse } from "next/server";
import type { z } from "zod";
import { fieldErrorsFrom } from "./validation";

export function apiError(
  message: string,
  status = 400,
  fields?: Record<string, string>,
) {
  return NextResponse.json({ error: message, fields }, { status });
}

export function validationError(error: z.ZodError) {
  return NextResponse.json(
    {
      error: "Periksa kembali data yang diisi.",
      fields: fieldErrorsFrom(error),
    },
    { status: 400 },
  );
}

export async function readJson(request: Request): Promise<unknown | null> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
}

export function databaseError(error: unknown) {
  console.error("[CIBOM API]", error);
  return apiError("Terjadi kendala di server. Coba lagi sebentar.", 500);
}
