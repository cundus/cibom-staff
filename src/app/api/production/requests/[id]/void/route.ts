import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, stockReversalSchema } from "@/lib/validation";
import { voidKitchenUsage } from "@/services/kitchen-requests";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Catatan tidak ditemukan.", 404);

  const parsed = stockReversalSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali alasannya.");
  }
  try {
    const usage = await voidKitchenUsage(id, parsed.data.reason, auth.user.id);
    return NextResponse.json({ usage });
  } catch (error) {
    return handleRouteError(error);
  }
});
