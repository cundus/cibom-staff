import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { doughSaveSchema } from "@/lib/validation";
import { saveDough } from "@/services/doughs";

/** Buat adonan baru, atau ubah bila `id` dikirim. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const parsed = doughSaveSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data adonan.");
  }

  try {
    return NextResponse.json({ dough: await saveDough(parsed.data, auth.user.id) });
  } catch (error) {
    return handleRouteError(error);
  }
});
