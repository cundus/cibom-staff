import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { paymentMethodCreateSchema } from "@/lib/validation";
import { getPaymentMethodList } from "@/queries/payment-methods";
import { refreshMasterData } from "@/queries/master-cache";
import { createPaymentMethod } from "@/services/payment-methods";

export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const methods = await getPaymentMethodList();
  return NextResponse.json({ methods });
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const parsed = paymentMethodCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(
      parsed.error,
      "Periksa kembali data metode pembayaran.",
    );
  }

  try {
    const method = await createPaymentMethod(parsed.data, auth.user.id);
    refreshMasterData();
    return NextResponse.json({ method }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
