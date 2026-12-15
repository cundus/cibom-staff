import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { outletRequestCreateSchema } from "@/lib/validation";
import { createOutletRequest } from "@/services/outlet-requests";

/** Permintaan yang dibuat admin. Staff mengisinya lewat tutup shift. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const parsed = outletRequestCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali permintaan barang.");
  }
  try {
    const created = await createOutletRequest(parsed.data, auth.user.id);
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
