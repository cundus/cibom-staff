import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { masterRequestCreateSchema } from "@/lib/validation";
import { createMasterRequest } from "@/services/master-requests";

/** Staff penjualan mengajukan produk/cabang baru ke Admin (H08). */
export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;

  const parsed = masterRequestCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data pengajuan master.");
  }

  try {
    const masterRequest = await createMasterRequest(
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ request: masterRequest }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
