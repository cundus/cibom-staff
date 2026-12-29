import { and, eq, inArray, ne } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  doughMaterials,
  doughProducts,
  doughs,
  products,
  rawMaterials,
} from "@/db/schema";
import type { doughSaveSchema } from "@/lib/validation";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type DoughInput = z.infer<typeof doughSaveSchema>;

/** Buat atau ubah adonan beserta daftar bahan dan menu hasilnya. */
export async function saveDough(input: DoughInput, actorId: string) {
  try {
    return await db.transaction(async (tx) => {
      const materials = await tx
        .select({ id: rawMaterials.id, name: rawMaterials.name })
        .from(rawMaterials)
        .where(
          and(
            inArray(rawMaterials.id, input.materialIds),
            eq(rawMaterials.isActive, true),
            eq(rawMaterials.isComplete, true),
          ),
        );
      if (materials.length !== input.materialIds.length) {
        throw new ServiceError(
          "Sebagian bahan tidak ditemukan, nonaktif, atau datanya belum lengkap.",
          400,
          { materialIds: "Periksa kembali bahan yang dipilih" },
        );
      }

      const menus = await tx
        .select({ id: products.id, name: products.name })
        .from(products)
        .where(
          and(
            inArray(products.id, input.productIds),
            eq(products.isActive, true),
          ),
        );
      if (menus.length !== input.productIds.length) {
        throw new ServiceError("Sebagian menu tidak ditemukan atau nonaktif.", 400, {
          productIds: "Periksa kembali menu yang dipilih",
        });
      }

      const takenClauses = [inArray(doughProducts.productId, input.productIds)];
      if (input.id) takenClauses.push(ne(doughProducts.doughId, input.id));
      const [taken] = await tx
        .select({ menu: products.name, dough: doughs.name })
        .from(doughProducts)
        .innerJoin(products, eq(products.id, doughProducts.productId))
        .innerJoin(doughs, eq(doughs.id, doughProducts.doughId))
        .where(and(...takenClauses))
        .limit(1);
      if (taken) {
        throw new ServiceError(`${taken.menu} sudah masuk ${taken.dough}.`, 409, {
          productIds: `${taken.menu} sudah masuk ${taken.dough}`,
        });
      }

      const values = {
        name: input.name,
        notes: input.notes ?? null,
        isActive: input.isActive,
        updatedById: actorId,
        updatedAt: new Date(),
      };

      let before = {};
      let doughId = input.id;
      if (doughId) {
        const [existing] = await tx
          .select()
          .from(doughs)
          .where(eq(doughs.id, doughId))
          .for("update")
          .limit(1);
        if (!existing) throw new ServiceError("Adonan tidak ditemukan.", 404);

        const oldMaterials = await tx
          .delete(doughMaterials)
          .where(eq(doughMaterials.doughId, doughId))
          .returning({ id: doughMaterials.rawMaterialId });
        const oldProducts = await tx
          .delete(doughProducts)
          .where(eq(doughProducts.doughId, doughId))
          .returning({ id: doughProducts.productId });
        before = {
          name: existing.name,
          notes: existing.notes,
          isActive: existing.isActive,
          materialIds: oldMaterials.map((row) => row.id),
          productIds: oldProducts.map((row) => row.id),
        };
        await tx.update(doughs).set(values).where(eq(doughs.id, doughId));
      } else {
        const [created] = await tx
          .insert(doughs)
          .values(values)
          .returning({ id: doughs.id });
        doughId = created.id;
      }

      const savedId = doughId;
      await tx
        .insert(doughMaterials)
        .values(
          input.materialIds.map((rawMaterialId) => ({
            doughId: savedId,
            rawMaterialId,
          })),
        );
      await tx
        .insert(doughProducts)
        .values(
          input.productIds.map((productId) => ({ doughId: savedId, productId })),
        );

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.DOUGH_SAVE,
          entityType: AUDIT_ENTITY_TYPES.DOUGH,
          entityId: savedId,
          reason: input.id ? "Ubah adonan" : "Tambah adonan",
          before,
          after: {
            name: input.name,
            notes: input.notes ?? null,
            isActive: input.isActive,
            materialIds: input.materialIds,
            productIds: input.productIds,
            materials: materials.map((row) => row.name),
            menus: menus.map((row) => row.name),
          },
        },
        tx,
      );
      return { id: savedId };
    });
  } catch (error) {
    if (isUniqueViolation(error, "doughs_name_unique")) {
      throw new ServiceError("Nama adonan sudah dipakai.", 409, {
        name: "Pakai nama lain",
      });
    }
    if (isUniqueViolation(error, "dough_products_product_unique")) {
      throw new ServiceError("Menu ini sudah masuk adonan lain.", 409, {
        productIds: "Muat ulang halaman lalu periksa lagi",
      });
    }
    throw error;
  }
}
