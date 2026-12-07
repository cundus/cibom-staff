import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import { businessUnits, products } from "@/db/schema";
import type { productSchema, productUpdateSchema } from "@/lib/validation";
import { isProductNameTaken } from "@/queries/products";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type ProductInput = z.infer<typeof productSchema>;
type ProductUpdateInput = z.infer<typeof productUpdateSchema>;

const NAME_TAKEN = "Nama produk sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Pastikan unit usaha yang dipilih ada; `null` berarti produk bersama. */
async function validateBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | null | undefined,
) {
  if (!businessUnitId) return null;
  const [unit] = await executor
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(eq(businessUnits.id, businessUnitId))
    .limit(1);
  if (!unit) {
    throw new ServiceError("Unit usaha tidak ditemukan.", 400, {
      businessUnitId: "Pilih unit usaha yang valid",
    });
  }
  return unit.id;
}

/** Tambah produk baru (boleh oleh staff saat buka shift maupun admin). */
export async function createProduct(input: ProductInput, createdById: string) {
  return db.transaction(async (tx) => {
    const businessUnitId = await validateBusinessUnit(
      tx,
      input.businessUnitId,
    );

    const [product] = await onUniqueViolation(
      () =>
        tx
          .insert(products)
          .values({
            name: input.name,
            category: input.category,
            sellPrice: input.sellPrice,
            hpp: input.hpp ?? 0,
            businessUnitId,
            createdById,
          })
          .returning({
            id: products.id,
            name: products.name,
            category: products.category,
            sellPrice: products.sellPrice,
            hpp: products.hpp,
            businessUnitId: products.businessUnitId,
          }),
      () => new ServiceError("Nama produk sudah ada. Pilih dari daftar saja.", 409),
    );

    await recordAudit(
      {
        actorId: createdById,
        action: AUDIT_ACTIONS.PRODUCT_CREATE,
        entityType: AUDIT_ENTITY_TYPES.PRODUCT,
        entityId: product.id,
        reason: "Tambah produk baru",
        before: {},
        after: {
          name: product.name,
          category: product.category,
          sellPrice: product.sellPrice,
          hpp: product.hpp,
          businessUnitId: product.businessUnitId,
          isActive: true,
        },
      },
      tx,
    );

    return product;
  });
}

export async function updateProduct(
  id: string,
  input: ProductUpdateInput,
  actorId: string,
) {
  if (await isProductNameTaken(input.name, id)) throw nameTaken();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: products.name,
        category: products.category,
        sellPrice: products.sellPrice,
        hpp: products.hpp,
        businessUnitId: products.businessUnitId,
        isActive: products.isActive,
      })
      .from(products)
      .where(eq(products.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Produk tidak ditemukan.", 404);
    }

    // Field yang tidak dikirim mempertahankan unit usaha lama (kompatibel
    // dengan klien lama); `null` eksplisit berarti produk bersama.
    const businessUnitId =
      input.businessUnitId === undefined
        ? existing.businessUnitId
        : await validateBusinessUnit(tx, input.businessUnitId);

    const [product] = await onUniqueViolation(
      () =>
        tx
          .update(products)
          .set({
            name: input.name,
            category: input.category,
            sellPrice: input.sellPrice,
            hpp: input.hpp,
            businessUnitId,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(products.id, id))
          .returning({
            id: products.id,
            name: products.name,
            category: products.category,
            sellPrice: products.sellPrice,
            hpp: products.hpp,
            businessUnitId: products.businessUnitId,
            isActive: products.isActive,
          }),
      nameTaken,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.PRODUCT_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.PRODUCT,
        entityId: id,
        reason: "Ubah data produk",
        before: existing,
        after: {
          name: product.name,
          category: product.category,
          sellPrice: product.sellPrice,
          hpp: product.hpp,
          businessUnitId: product.businessUnitId,
          isActive: product.isActive,
        },
      },
      tx,
    );

    return product;
  });
}
