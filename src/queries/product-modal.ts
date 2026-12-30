import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { productionBatches } from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { getKitchenPricing } from "./kitchen-costs";

export type MaterialCost = {
  cost: number;
  /** `false` bila belum pernah ada catatan produksinya; angka ketikan lama. */
  confirmed: boolean;
};

/**
 * Modal bahan per porsi menurut Catat produksi: hari produksi terakhir sampai
 * tanggal `day`, atau produksi pertama untuk tanggal sebelumnya. Tanpa catatan
 * produksi dipakai angka yang tersimpan (`stored`).
 */
export async function loadMaterialCosts() {
  const day = sql<string>`to_char(${productionBatches.productionDate} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  const rows = await db
    .select({
      productId: productionBatches.productId,
      day,
      cost: sql<number>`round(sum(${productionBatches.totalMaterialCost})::numeric / sum(${productionBatches.qtyProduced}))`.mapWith(Number),
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.status, "ACTIVE"),
        isNull(productionBatches.sourceShiftId),
        gt(productionBatches.totalMaterialCost, 0),
        gt(productionBatches.qtyProduced, 0),
      ),
    )
    .groupBy(productionBatches.productId, sql`2`)
    .orderBy(asc(sql`2`));
  const byProduct = new Map<string, { day: string; cost: number }[]>();
  for (const row of rows) {
    const days = byProduct.get(row.productId) ?? [];
    days.push(row);
    byProduct.set(row.productId, days);
  }
  return (productId: string | null, soldDay: string, stored: number): MaterialCost => {
    const days = productId ? byProduct.get(productId) : undefined;
    if (!days) return { cost: stored, confirmed: false };
    const produced = days.findLast((item) => item.day <= soldDay) ?? days[0];
    return { cost: produced.cost, confirmed: true };
  };
}

/**
 * Biaya dapur per porsi tiap bulan `YYYY-MM`, sama dengan menu Biaya & harga
 * dapur. Bulan yang sudah lewat memakai rata-rata porsi di akhir bulan itu,
 * supaya laporannya tidak ikut berubah.
 */
export async function getKitchenCostByMonth(months: readonly string[]) {
  const today = jakartaDateKey();
  return new Map(
    await Promise.all(
      [...new Set(months)].map(async (month) => {
        const [year, number] = month.split("-").map(Number);
        const nextMonth = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
        const { costPerPortion } = await getKitchenPricing(
          nextMonth < today ? nextMonth : today,
          month,
        );
        return [month, costPerPortion ?? 0] as const;
      }),
    ),
  );
}
