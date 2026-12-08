import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, productRecipeUpsertSchema } from "@/lib/validation";
import { listProductsWithRecipes } from "@/queries/recipes";
import { upsertProductRecipe } from "@/services/recipes";

export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("inventory:view");
  if (auth.error) return auth.error;

  const params = new URL(request.url).searchParams;
  const rawUnit = params.get("businessUnitId")?.trim();
  const result = await listProductsWithRecipes({
    businessUnitId: rawUnit && isUuid(rawUnit) ? rawUnit : undefined,
    q: params.get("q") ?? undefined,
    onlyMissing: params.get("onlyMissing") === "true",
  });
  return NextResponse.json(result);
});

const saveRecipe = withRouteErrors(async function saveRecipe(
  request: Request,
) {
  const auth = await requireApiPermission("inventory:manage");
  if (auth.error) return auth.error;

  const parsed = productRecipeUpsertSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali resep produk.");
  }

  try {
    const recipe = await upsertProductRecipe(parsed.data, auth.user.id);
    return NextResponse.json({ recipe });
  } catch (error) {
    return handleRouteError(error);
  }
});

/** POST dan PUT sama-sama melakukan upsert agar mudah dipakai dari klien. */
export const POST = saveRecipe;
export const PUT = saveRecipe;
