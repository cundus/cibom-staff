import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { listActiveRawMaterials } from "@/queries/raw-materials";
import { listProductsWithRecipes } from "@/queries/recipes";
import { RecipeManager } from "./recipe-manager";

export const metadata: Metadata = {
  title: "Resep & HPP",
};

export default async function RecipesPage() {
  const user = await requirePermission("inventory:view");
  const canManage = hasPermission(
    user.role,
    "inventory:manage",
    user.permissions,
  );

  const [initialRecipes, rawMaterials, businessUnits] = await Promise.all([
    listProductsWithRecipes(),
    listActiveRawMaterials(),
    listActiveBusinessUnits(),
  ]);

  return (
    <RecipeManager
      initialProducts={initialRecipes.rows}
      rawMaterials={rawMaterials}
      businessUnits={businessUnits}
      canManage={canManage}
    />
  );
}
