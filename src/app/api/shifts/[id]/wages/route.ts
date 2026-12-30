import { NextResponse } from "next/server";
import { apiError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { shiftWageSchema } from "@/lib/wages";
import { recordShiftWage } from "@/services/wages";

/** Tandai uang harian seseorang di shift yang sedang berjalan. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = shiftWageSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);

  return NextResponse.json(await recordShiftWage(id, auth.user.id, parsed.data));
});
