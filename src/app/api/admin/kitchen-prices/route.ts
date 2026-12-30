import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiOwner } from "@/lib/auth";
import { kitchenPriceSchema } from "@/lib/kitchen-costs";
import { saveKitchenPrices } from "@/services/kitchen-costs";

/** Tetapkan harga dapur ke gerobak untuk satu atau beberapa menu. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;
  const parsed = kitchenPriceSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  try {
    return NextResponse.json(await saveKitchenPrices(parsed.data, auth.user.id));
  } catch (error) {
    return handleRouteError(error);
  }
});
