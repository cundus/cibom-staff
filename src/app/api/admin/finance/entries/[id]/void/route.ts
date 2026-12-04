import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, voidFinanceEntrySchema } from "@/lib/validation";
import { voidFinanceEntry } from "@/services/finance";

/** Batalkan catatan keuangan (ACTIVE → VOID) dengan alasan wajib. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("finance:manage");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const { id } = await context.params;
  if (!isUuid(id)) {
    return apiError("Catatan keuangan tidak ditemukan.", 404);
  }

  const parsed = voidFinanceEntrySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan.");
  }

  try {
    const entry = await voidFinanceEntry(id, admin.id, parsed.data.reason);
    return NextResponse.json({ entry });
  } catch (error) {
    return handleRouteError(error);
  }
});
