import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  kitchenCostRates,
  kitchenCosts,
  kitchenPrices,
  kitchenSettings,
} from "@/db/schema";
import type {
  KitchenCostInput,
  KitchenPriceInput,
  KitchenSettingsInput,
} from "@/lib/kitchen-costs";
import { getKitchenPricing } from "@/queries/kitchen-costs";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

/** Simpan satu biaya dapur. Nominal sengaja tidak ditulis di audit log. */
export async function saveKitchenCost(input: KitchenCostInput, actorId: string) {
  try {
    return await db.transaction(async (tx) => {
      const values = { category: input.category, name: input.name };
      const [cost] = input.id
        ? await tx
            .update(kitchenCosts)
            .set(values)
            .where(eq(kitchenCosts.id, input.id))
            .returning({ id: kitchenCosts.id })
        : await tx
            .insert(kitchenCosts)
            .values(values)
            .returning({ id: kitchenCosts.id });
      if (!cost) throw new ServiceError("Biaya tidak ditemukan.", 404);

      const rate = {
        monthlyAmount: input.monthlyAmount,
        dailyAmount: input.dailyAmount,
        workDays: input.dailyAmount > 0 ? input.workDays : 0,
        createdById: actorId,
      };
      await tx
        .insert(kitchenCostRates)
        .values({ costId: cost.id, startMonth: input.startMonth, ...rate })
        .onConflictDoUpdate({
          target: [kitchenCostRates.costId, kitchenCostRates.startMonth],
          set: { ...rate, createdAt: new Date() },
        });
      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.KITCHEN_COST_SAVE,
          entityType: AUDIT_ENTITY_TYPES.KITCHEN_COST,
          entityId: cost.id,
          reason: `Biaya dapur disimpan, berlaku mulai ${input.startMonth}`,
          before: {},
          after: { name: input.name, startMonth: input.startMonth },
        },
        tx,
      );
      return cost;
    });
  } catch (error) {
    if (isUniqueViolation(error, "kitchen_costs_name_unique")) {
      throw new ServiceError("Nama biaya ini sudah ada di daftar.", 409, {
        name: "Nama sudah dipakai",
      });
    }
    throw error;
  }
}

/** Atur hari produksi dan porsi sehari; porsi `null` berarti otomatis. */
export async function saveKitchenSettings(input: KitchenSettingsInput) {
  await db
    .insert(kitchenSettings)
    .values({ id: 1, ...input })
    .onConflictDoUpdate({ target: kitchenSettings.id, set: input });
}

/**
 * Tetapkan harga dapur = modal saat ini + untung. Modal dihitung ulang di sini
 * dan harus sama dengan yang dilihat owner.
 */
export async function saveKitchenPrices(
  input: KitchenPriceInput,
  actorId: string,
) {
  const { menus } = await getKitchenPricing();
  const byId = new Map(menus.map((menu) => [menu.id, menu]));
  const rows = new Map(
    input.items.map((item) => {
      const menu = byId.get(item.productId);
      if (!menu) throw new ServiceError("Menu tidak ditemukan.", 404);
      if (menu.modal === null || menu.modal !== item.modal) {
        throw new ServiceError(
          "Modal dapur baru saja berubah. Muat ulang halaman lalu periksa lagi.",
          409,
        );
      }
      return [
        menu.id,
        {
          productId: menu.id,
          margin: input.margin,
          price: menu.modal + input.margin,
          updatedById: actorId,
        },
      ];
    }),
  );
  await db.transaction(async (tx) => {
    await tx
      .insert(kitchenPrices)
      .values([...rows.values()])
      .onConflictDoUpdate({
        target: kitchenPrices.productId,
        set: {
          margin: sql`excluded.margin`,
          price: sql`excluded.price`,
          updatedById: actorId,
          updatedAt: new Date(),
        },
      });
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.KITCHEN_PRICE_SAVE,
        entityType: AUDIT_ENTITY_TYPES.KITCHEN_COST,
        entityId: [...rows.keys()][0],
        reason: "Harga dapur ke gerobak ditetapkan",
        before: {},
        after: { menus: [...rows.keys()].map((id) => byId.get(id)!.name) },
      },
      tx,
    );
  });
  return { saved: rows.size };
}
