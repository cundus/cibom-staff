import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { kitchenUsageSchema } from "@/lib/validation";
import { recordKitchenUsage } from "@/services/kitchen-requests";

/** Catat barang gudang yang dipakai dapur. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;

  const parsed = kitchenUsageSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali barangnya.");
  }
  try {
    const usage = await recordKitchenUsage(parsed.data, auth.user.id);
    return NextResponse.json({ usage }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
