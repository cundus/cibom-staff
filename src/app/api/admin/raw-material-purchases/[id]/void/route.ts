import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import {
  isUuid,
  rawMaterialPurchaseVoidSchema,
} from "@/lib/validation";
import { voidRawMaterialPurchase } from "@/services/raw-material-purchases";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Nota belanja tidak ditemukan.", 404);

  const parsed = rawMaterialPurchaseVoidSchema.safeParse(
    await readJson(request),
  );
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa alasan pembatalan nota.");
  }

  try {
    const purchase = await voidRawMaterialPurchase(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ purchase });
  } catch (error) {
    return handleRouteError(error);
  }
});
