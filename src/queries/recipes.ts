import { and, asc, eq, ilike, inArray, isNull, or, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  businessUnits,
  productRecipeItems,
  productRecipes,
  products,
  rawMaterials,
} from "@/db/schema";
import {
  computeRecipeCostSummary,
  type RecipeCostSummary,
} from "@/lib/inventory";

export type RecipeListFilters = {
  /** Bila diisi, tampilkan produk unit tersebut plus produk bersama. */
  businessUnitId?: string;
  q?: string;
  onlyMissing?: boolean;
};

export type RecipeMaterialRow = {
  id: string;
  rawMaterialId: string;
  rawMaterialName: string;
  usageUnit: string;
  purchaseUnit: string;
  avgUnitCostCents: number;
  qtyRequired: number;
  subtotalCostCents: number;
};

export type RecipeRow = {
  id: string;
  batchYield: number;
  notes: string | null;
  updatedAt: string;
  items: RecipeMaterialRow[];
  summary: RecipeCostSummary;
};

export type ProductWithRecipeRow = {
  id: string;
  name: string;
  category: string;
  hpp: number;
  businessUnitId: string | null;
  businessUnitName: string | null;
  businessUnitCode: string | null;
  isActive: boolean;
  recipe: RecipeRow | null;
  /** Estimasi HPP per unit dari resep (rupiah), null bila resep belum ada. */
  estimatedUnitHpp: number | null;
  /** Selisih estimasi resep terhadap HPP master (rupiah). */
  hppDifference: number | null;
};

async function loadRecipeItems(recipeIds: string[]) {
  const itemsByRecipe = new Map<string, RecipeMaterialRow[]>();
  if (recipeIds.length === 0) return itemsByRecipe;

  const rows = await db
    .select({
      id: productRecipeItems.id,
      recipeId: productRecipeItems.recipeId,
      rawMaterialId: productRecipeItems.rawMaterialId,
      rawMaterialName: rawMaterials.name,
      usageUnit: rawMaterials.usageUnit,
      purchaseUnit: rawMaterials.purchaseUnit,
      avgUnitCostCents: rawMaterials.avgUnitCostCents,
      qtyRequired: productRecipeItems.qtyRequired,
    })
    .from(productRecipeItems)
    .innerJoin(rawMaterials, eq(rawMaterials.id, productRecipeItems.rawMaterialId))
    .where(inArray(productRecipeItems.recipeId, recipeIds))
    .orderBy(asc(rawMaterials.name), asc(productRecipeItems.id));

  for (const row of rows) {
    const list = itemsByRecipe.get(row.recipeId) ?? [];
    list.push({
      id: row.id,
      rawMaterialId: row.rawMaterialId,
      rawMaterialName: row.rawMaterialName,
      usageUnit: row.usageUnit,
      purchaseUnit: row.purchaseUnit,
      avgUnitCostCents: row.avgUnitCostCents,
      qtyRequired: row.qtyRequired,
      subtotalCostCents: row.qtyRequired * row.avgUnitCostCents,
    });
    itemsByRecipe.set(row.recipeId, list);
  }

  return itemsByRecipe;
}

/**
 * Semua produk aktif beserta resep (bila sudah ada), biaya bahan terkini,
 * estimasi HPP resep, dan selisihnya terhadap `products.hpp`.
 */
export async function listProductsWithRecipes(
  filters: RecipeListFilters = {},
) {
  const conditions: SQL[] = [eq(products.isActive, true)];
  if (filters.businessUnitId) {
    conditions.push(
      or(
        eq(products.businessUnitId, filters.businessUnitId),
        isNull(products.businessUnitId),
      )!,
    );
  }
  const query = filters.q?.trim();
  if (query) conditions.push(ilike(products.name, `%${query}%`));

  const productRows = await db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      hpp: products.hpp,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
      businessUnitCode: businessUnits.code,
      isActive: products.isActive,
      recipeId: productRecipes.id,
      batchYield: productRecipes.batchYield,
      recipeNotes: productRecipes.notes,
      recipeUpdatedAt: productRecipes.updatedAt,
    })
    .from(products)
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .leftJoin(productRecipes, eq(productRecipes.productId, products.id))
    .where(and(...conditions))
    .orderBy(asc(products.category), asc(products.name));

  const recipeIds = productRows
    .map((row) => row.recipeId)
    .filter((id): id is string => Boolean(id));
  const itemsByRecipe = await loadRecipeItems(recipeIds);

  const allRows: ProductWithRecipeRow[] = productRows.map((row) => {
    if (!row.recipeId) {
      return {
        id: row.id,
        name: row.name,
        category: row.category,
        hpp: row.hpp,
        businessUnitId: row.businessUnitId,
        businessUnitName: row.businessUnitName,
        businessUnitCode: row.businessUnitCode,
        isActive: row.isActive,
        recipe: null,
        estimatedUnitHpp: null,
        hppDifference: null,
      };
    }

    const items = itemsByRecipe.get(row.recipeId) ?? [];
    const summary = computeRecipeCostSummary(items, row.batchYield ?? 1);
    return {
      id: row.id,
      name: row.name,
      category: row.category,
      hpp: row.hpp,
      businessUnitId: row.businessUnitId,
      businessUnitName: row.businessUnitName,
      businessUnitCode: row.businessUnitCode,
      isActive: row.isActive,
      recipe: {
        id: row.recipeId,
        batchYield: row.batchYield ?? 1,
        notes: row.recipeNotes,
        updatedAt: (row.recipeUpdatedAt ?? new Date()).toISOString(),
        items,
        summary,
      },
      estimatedUnitHpp: summary.unitHppRupiah,
      hppDifference: summary.unitHppRupiah - row.hpp,
    };
  });

  const totals = {
    activeProductCount: allRows.length,
    recipeCount: allRows.filter((row) => row.recipe !== null).length,
    hppMismatchCount: allRows.filter(
      (row) => row.recipe !== null && row.hppDifference !== 0,
    ).length,
  };

  return {
    rows: filters.onlyMissing
      ? allRows.filter((row) => row.recipe === null)
      : allRows,
    totals,
  };
}

export type ProductRecipeList = Awaited<
  ReturnType<typeof listProductsWithRecipes>
>;

/** Resep satu produk (untuk API detail / modal), `null` bila belum ada. */
export async function getRecipeByProductId(productId: string) {
  const [product] = await db
    .select({
      id: products.id,
      name: products.name,
      category: products.category,
      hpp: products.hpp,
      businessUnitId: products.businessUnitId,
      isActive: products.isActive,
    })
    .from(products)
    .where(eq(products.id, productId))
    .limit(1);
  if (!product) return null;

  const [recipe] = await db
    .select({
      id: productRecipes.id,
      batchYield: productRecipes.batchYield,
      notes: productRecipes.notes,
      updatedAt: productRecipes.updatedAt,
    })
    .from(productRecipes)
    .where(eq(productRecipes.productId, productId))
    .limit(1);
  if (!recipe) return { product, recipe: null };

  const itemsByRecipe = await loadRecipeItems([recipe.id]);
  const items = itemsByRecipe.get(recipe.id) ?? [];
  const summary = computeRecipeCostSummary(items, recipe.batchYield);

  return {
    product,
    recipe: {
      ...recipe,
      updatedAt: recipe.updatedAt.toISOString(),
      items,
      summary,
    },
  };
}
