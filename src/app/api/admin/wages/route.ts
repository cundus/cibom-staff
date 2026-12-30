import { NextResponse } from "next/server";
import { readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiOwner } from "@/lib/auth";
import { wagePersonSchema } from "@/lib/wages";
import { saveWagePerson } from "@/services/wages";

/** Simpan tarif uang harian dan gaji bulanan. Khusus owner. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;

  const parsed = wagePersonSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  return NextResponse.json(await saveWagePerson(parsed.data, auth.user.id));
});
