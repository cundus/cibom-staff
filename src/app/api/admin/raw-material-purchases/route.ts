import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { isUuid, rawMaterialPurchaseSchema } from "@/lib/validation";
import {
  listRawMaterialPurchases,
  type PurchaseStatus,
} from "@/queries/raw-material-purchases";
import { createRawMaterialPurchase } from "@/services/raw-material-purchases";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parsePage(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("inventory:view");
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const today = jakartaDateKey();
  const fromKey = params.get("from") ?? today;
  const toKey = params.get("to") ?? today;
  if (!DATE_KEY.test(fromKey) || !DATE_KEY.test(toKey)) {
    return apiError("Format tanggal tidak valid.", 400);
  }

  const rawStatus = params.get("status");
  const status: PurchaseStatus | undefined =
    rawStatus === "ACTIVE" || rawStatus === "VOID" ? rawStatus : undefined;
  const rawUnit = params.get("businessUnitId")?.trim();
  const businessUnitId =
    rawUnit === "SHARED"
      ? null
      : rawUnit && isUuid(rawUnit)
        ? rawUnit
        : undefined;

  try {
    const result = await listRawMaterialPurchases({
      fromKey,
      toKey,
      businessUnitId,
      status,
      q: params.get("q") ?? undefined,
      page: parsePage(params.get("page"), 1),
      pageSize: parsePage(params.get("pageSize"), 20),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const parsed = rawMaterialPurchaseSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali nota belanja bahan.");
  }

  try {
    const purchase = await createRawMaterialPurchase(
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ purchase }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
