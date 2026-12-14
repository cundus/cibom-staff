import { eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  productRecipeItems,
  productRecipes,
  products,
  rawMaterials,
} from "@/db/schema";
import { computeRecipeCostSummary } from "@/lib/inventory";
import type { productRecipeUpsertSchema } from "@/lib/validation";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
} from "./audit";
import { ServiceError } from "./errors";

type ProductRecipeInput = z.infer<typeof productRecipeUpsertSchema>;

/**
 * Simpan/ubah resep produk (1 produk = 1 resep) secara atomik: ganti seluruh
 * item, hitung estimasi HPP, dan opsional terapkan langsung ke `products.hpp`.
 */
export async function upsertProductRecipe(
  input: ProductRecipeInput,
  actorId: string,
) {
  const uniqueIds = new Set(input.items.map((item) => item.rawMaterialId));
  if (uniqueIds.size !== input.items.length) {
    throw new ServiceError(
      "Bahan baku yang sama tidak boleh dipilih dua kali dalam resep.",
      400,
      { items: "Hapus bahan yang duplikat" },
    );
  }

  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({
        id: products.id,
        name: products.name,
        hpp: products.hpp,
      })
      .from(products)
      .where(eq(products.id, input.productId))
      .for("update")
      .limit(1);
    if (!product) {
      throw new ServiceError("Produk tidak ditemukan.", 404, {
        productId: "Pilih produk yang valid",
      });
    }

    const materialIds = [...uniqueIds];
    const materials = await tx
      .select({
        id: rawMaterials.id,
        name: rawMaterials.name,
        usageUnit: rawMaterials.usageUnit,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
        isComplete: rawMaterials.isComplete,
      })
      .from(rawMaterials)
      .where(inArray(rawMaterials.id, materialIds));
    if (materials.length !== materialIds.length) {
      throw new ServiceError(
        "Sebagian bahan baku pada resep tidak ditemukan.",
        400,
        { items: "Periksa kembali bahan yang dipilih" },
      );
    }
    const incomplete = materials.find((material) => !material.isComplete);
    if (incomplete) {
      throw new ServiceError(
        `Lengkapi satuan dan isi ${incomplete.name} di Data barang dulu.`,
        409,
        { items: `Data ${incomplete.name} belum lengkap` },
      );
    }
    const materialById = new Map(
      materials.map((material) => [material.id, material]),
    );

    const [existingRecipe] = await tx
      .select({
        id: productRecipes.id,
        batchYield: productRecipes.batchYield,
        notes: productRecipes.notes,
      })
      .from(productRecipes)
      .where(eq(productRecipes.productId, product.id))
      .for("update")
      .limit(1);

    const existingItems = existingRecipe
      ? await tx
          .select({
            rawMaterialId: productRecipeItems.rawMaterialId,
            qtyRequired: productRecipeItems.qtyRequired,
          })
          .from(productRecipeItems)
          .where(eq(productRecipeItems.recipeId, existingRecipe.id))
      : [];

    const summary = computeRecipeCostSummary(
      input.items.map((item) => ({
        qtyRequired: item.qtyRequired,
        avgUnitCostCents:
          materialById.get(item.rawMaterialId)?.avgUnitCostCents ?? 0,
      })),
      input.batchYield,
    );
    const now = new Date();

    let recipeId: string;
    if (existingRecipe) {
      recipeId = existingRecipe.id;
      await tx
        .update(productRecipes)
        .set({
          batchYield: input.batchYield,
          notes: input.notes ?? null,
          updatedById: actorId,
          updatedAt: now,
        })
        .where(eq(productRecipes.id, recipeId));
      await tx
        .delete(productRecipeItems)
        .where(eq(productRecipeItems.recipeId, recipeId));
    } else {
      const [created] = await tx
        .insert(productRecipes)
        .values({
          productId: product.id,
          batchYield: input.batchYield,
          notes: input.notes ?? null,
          updatedById: actorId,
        })
        .returning({ id: productRecipes.id });
      recipeId = created.id;
    }

    await tx.insert(productRecipeItems).values(
      input.items.map((item) => ({
        recipeId,
        rawMaterialId: item.rawMaterialId,
        qtyRequired: item.qtyRequired,
      })),
    );

    const recipeItems = input.items.map((item) => {
      const material = materialById.get(item.rawMaterialId)!;
      return {
        rawMaterialId: material.id,
        rawMaterialName: material.name,
        usageUnit: material.usageUnit,
        qtyRequired: item.qtyRequired,
        avgUnitCostCents: material.avgUnitCostCents,
        subtotalCostCents: item.qtyRequired * material.avgUnitCostCents,
      };
    });

    let updatedHpp: number | null = null;
    if (input.syncProductHpp === true) {
      updatedHpp = summary.unitHppRupiah;
      await tx
        .update(products)
        .set({ hpp: updatedHpp, updatedAt: now })
        .where(eq(products.id, product.id));

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.PRODUCT_UPDATE,
          entityType: AUDIT_ENTITY_TYPES.PRODUCT,
          entityId: product.id,
          reason: "Terapkan estimasi HPP dari resep produk",
          before: { hpp: product.hpp },
          after: { hpp: updatedHpp },
        },
        tx,
      );
    }

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.PRODUCT_RECIPE_UPSERT,
        entityType: AUDIT_ENTITY_TYPES.PRODUCT_RECIPE,
        entityId: recipeId,
        reason: "Atur resep/BOM produk",
        before: existingRecipe
          ? {
              productId: product.id,
              batchYield: existingRecipe.batchYield,
              notes: existingRecipe.notes,
              items: existingItems,
            }
          : {},
        after: {
          productId: product.id,
          batchYield: input.batchYield,
          notes: input.notes ?? null,
          items: recipeItems,
          estimatedUnitHpp: summary.unitHppRupiah,
          syncProductHpp: input.syncProductHpp === true,
        },
      },
      tx,
    );

    return {
      recipeId,
      productId: product.id,
      batchYield: input.batchYield,
      notes: input.notes ?? null,
      items: recipeItems,
      summary,
      updatedHpp,
    };
  });
}

/** Tombol cepat: terapkan estimasi HPP resep ke HPP master produk. */
export async function syncProductHppFromRecipe(
  productId: string,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [product] = await tx
      .select({
        id: products.id,
        name: products.name,
        hpp: products.hpp,
      })
      .from(products)
      .where(eq(products.id, productId))
      .for("update")
      .limit(1);
    if (!product) {
      throw new ServiceError("Produk tidak ditemukan.", 404);
    }

    const [recipe] = await tx
      .select({
        id: productRecipes.id,
        batchYield: productRecipes.batchYield,
      })
      .from(productRecipes)
      .where(eq(productRecipes.productId, productId))
      .limit(1);
    if (!recipe) {
      throw new ServiceError(
        "Produk ini belum punya resep. Atur resep terlebih dahulu.",
        409,
      );
    }

    const items = await tx
      .select({
        qtyRequired: productRecipeItems.qtyRequired,
        avgUnitCostCents: rawMaterials.avgUnitCostCents,
      })
      .from(productRecipeItems)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, productRecipeItems.rawMaterialId),
      )
      .where(eq(productRecipeItems.recipeId, recipe.id));

    const summary = computeRecipeCostSummary(items, recipe.batchYield);
    const now = new Date();
    const [updated] = await tx
      .update(products)
      .set({ hpp: summary.unitHppRupiah, updatedAt: now })
      .where(eq(products.id, productId))
      .returning({ id: products.id, hpp: products.hpp });

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.PRODUCT_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.PRODUCT,
        entityId: productId,
        reason: "Terapkan estimasi HPP dari resep produk",
        before: { hpp: product.hpp },
        after: { hpp: updated.hpp },
      },
      tx,
    );

    return { productId, hpp: updated.hpp, summary };
  });
}
