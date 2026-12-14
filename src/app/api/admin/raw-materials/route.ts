import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission, requireApiPermission } from "@/lib/auth";
import {
  RAW_MATERIAL_CATEGORIES,
  type RawMaterialCategory,
} from "@/lib/inventory";
import { isUuid, rawMaterialSchema } from "@/lib/validation";
import { listRawMaterials } from "@/queries/raw-materials";
import { createRawMaterial } from "@/services/raw-materials";

export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("inventory:view");
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const rawCategory = params.get("category")?.trim();
  const category = RAW_MATERIAL_CATEGORIES.includes(
    rawCategory as RawMaterialCategory,
  )
    ? (rawCategory as RawMaterialCategory)
    : undefined;

  const rawUnit = params.get("businessUnitId")?.trim();
  const businessUnitId =
    rawUnit === "SHARED"
      ? null
      : rawUnit && isUuid(rawUnit)
        ? rawUnit
        : undefined;

  const rawMaterials = await listRawMaterials({
    category,
    businessUnitId,
    activeOnly: params.get("activeOnly") === "true",
    lowStockOnly: params.get("lowStockOnly") === "true",
    q: params.get("q") ?? undefined,
  });
  return NextResponse.json({ rawMaterials });
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiAnyPermission([
    "inventory:manage",
    "inventory:master",
  ]);
  if (auth.error) return auth.error;

  const parsed = rawMaterialSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data bahan baku.");
  }

  try {
    const rawMaterial = await createRawMaterial(parsed.data, auth.user.id);
    return NextResponse.json({ rawMaterial }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
