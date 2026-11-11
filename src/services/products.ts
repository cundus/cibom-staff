import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { products } from "@/db/schema";
import type { productSchema, productUpdateSchema } from "@/lib/validation";
import { isProductNameTaken, productExists } from "@/queries/products";
import { onUniqueViolation, ServiceError } from "./errors";

type ProductInput = z.infer<typeof productSchema>;
type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

const NAME_TAKEN = "Nama produk sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Tambah produk baru (boleh oleh staff saat buka shift maupun admin). */
export async function createProduct(input: ProductInput, createdById: string) {
  const [product] = await onUniqueViolation(
    () =>
      db
        .insert(products)
        .values({
          name: input.name,
          category: input.category,
          sellPrice: input.sellPrice,
          createdById,
        })
        .returning({
          id: products.id,
          name: products.name,
          category: products.category,
          sellPrice: products.sellPrice,
        }),
    () => new ServiceError("Nama produk sudah ada. Pilih dari daftar saja.", 409),
  );
  return product;
}

export async function updateProduct(id: string, input: ProductUpdateInput) {
  if (!(await productExists(id))) {
    throw new ServiceError("Produk tidak ditemukan.", 404);
  }
  if (await isProductNameTaken(input.name, id)) throw nameTaken();

  const [product] = await onUniqueViolation(
    () =>
      db
        .update(products)
        .set({
          name: input.name,
          category: input.category,
          sellPrice: input.sellPrice,
          isActive: input.isActive,
          updatedAt: new Date(),
        })
        .where(eq(products.id, id))
        .returning({
          id: products.id,
          name: products.name,
          category: products.category,
          sellPrice: products.sellPrice,
          isActive: products.isActive,
        }),
    nameTaken,
  );
  return product;
}
