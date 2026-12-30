import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiOwner } from "@/lib/auth";
import { kitchenCostSchema, kitchenSettingsSchema } from "@/lib/kitchen-costs";
import { saveKitchenCost, saveKitchenSettings } from "@/services/kitchen-costs";

/** Simpan satu biaya dapur. Khusus owner. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;
  const parsed = kitchenCostSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  try {
    return NextResponse.json(await saveKitchenCost(parsed.data, auth.user.id));
  } catch (error) {
    return handleRouteError(error);
  }
});

/** Atur hari produksi dan porsi sehari sebagai pembagi biaya dapur. */
export const PATCH = withRouteErrors(async function PATCH(request: Request) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;
  const parsed = kitchenSettingsSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  await saveKitchenSettings(parsed.data);
  return NextResponse.json({ ok: true });
});
