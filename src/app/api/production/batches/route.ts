import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission, type ApiUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isUuid, productionBatchCreateSchema } from "@/lib/validation";
import {
  listProductionBatches,
  type ProductionBatchStatus,
} from "@/queries/production-batches";
import { createProductionBatch } from "@/services/production-batches";

export const dynamic = "force-dynamic";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parsePage(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function canViewCosts(user: Pick<ApiUser, "role" | "permissions">) {
  return hasPermission(user.role, "product_hpp:view", user.permissions);
}

/** Samarkan nominal biaya/HPP untuk staff tanpa `product_hpp:view`. */
function hideCosts(
  batch: Awaited<ReturnType<typeof createProductionBatch>>,
) {
  return {
    ...batch,
    totalMaterialCost: null,
    unitHpp: null,
    items: batch.items.map((item) => ({
      ...item,
      unitCostCents: null,
      totalCost: null,
    })),
  };
}

export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("production:view");
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const fromKey = params.get("from") ?? undefined;
  const toKey = params.get("to") ?? undefined;
  if (
    (fromKey && !DATE_KEY.test(fromKey)) ||
    (toKey && !DATE_KEY.test(toKey))
  ) {
    return apiError("Format tanggal tidak valid.", 400);
  }

  const rawStatus = params.get("status");
  const status: ProductionBatchStatus | undefined =
    rawStatus === "ACTIVE" || rawStatus === "VOID" ? rawStatus : undefined;
  const rawUnit = params.get("businessUnitId")?.trim();
  const businessUnitId = rawUnit && isUuid(rawUnit) ? rawUnit : undefined;
  const rawProduct = params.get("productId")?.trim();
  const productId = rawProduct && isUuid(rawProduct) ? rawProduct : undefined;

  try {
    const result = await listProductionBatches({
      fromKey,
      toKey,
      businessUnitId,
      productId,
      status,
      // Retur cabang punya halaman sendiri (`/admin/produksi/stok`).
      source: "PRODUCTION",
      includeCosts: canViewCosts(auth.user),
      page: parsePage(params.get("page"), 1),
      pageSize: parsePage(params.get("pageSize"), 20),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;

  const parsed = productionBatchCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali catatan produksi.");
  }

  try {
    const batch = await createProductionBatch(parsed.data, auth.user.id);
    return NextResponse.json(
      { batch: canViewCosts(auth.user) ? batch : hideCosts(batch) },
      { status: 201 },
    );
  } catch (error) {
    return handleRouteError(error);
  }
});
