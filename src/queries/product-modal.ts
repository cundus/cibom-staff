import { and, asc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { productionBatches } from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { getKitchenCostByDay, getKitchenPricing } from "./kitchen-costs";

const productionDay = sql<string>`to_char(${productionBatches.productionDate} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;

/** Catat produksi yang berlaku, tanpa retur gerobak. */
const isProduction = and(
  eq(productionBatches.status, "ACTIVE"),
  isNull(productionBatches.sourceShiftId),
  gt(productionBatches.qtyProduced, 0),
);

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
  const rows = await db
    .select({
      productId: productionBatches.productId,
      day: productionDay,
      cost: sql<number>`round(sum(${productionBatches.totalMaterialCost})::numeric / sum(${productionBatches.qtyProduced}))`.mapWith(Number),
    })
    .from(productionBatches)
    .where(and(isProduction, gt(productionBatches.totalMaterialCost, 0)))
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

/** Rata-rata bulan `YYYY-MM` seperti menu Biaya & harga dapur. */
async function averageKitchenCost(month: string, today: string) {
  const [year, number] = month.split("-").map(Number);
  const nextMonth = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 10);
  // Bulan yang sudah lewat memakai rata-rata di akhir bulannya, supaya
  // laporannya tidak ikut berubah.
  const { costPerPortion } = await getKitchenPricing(
    nextMonth < today ? nextMonth : today,
    month,
  );
  return costPerPortion ?? 0;
}

/**
 * Biaya dapur per porsi untuk barang yang terjual pada `soldDays`: biaya dapur
 * sehari dibagi porsi yang diproduksi pada hari produksi terakhir. Produksi
 * hari ini baru dipakai besok karena catatannya belum tentu lengkap, kecuali
 * belum ada hari produksi lain. Sebelum produksi pernah dicatat dipakai
 * rata-rata porsi terjual.
 */
export async function loadKitchenCosts(soldDays: readonly string[]) {
  const today = jakartaDateKey();
  const produced = await db
    .select({
      day: productionDay,
      portions: sql<number>`sum(${productionBatches.qtyProduced})`.mapWith(Number),
    })
    .from(productionBatches)
    .where(isProduction)
    .groupBy(sql`1`)
    .orderBy(asc(sql`1`));
  const costByDay = await getKitchenCostByDay(produced.map((item) => item.day));
  const productionFor = (soldDay: string) => {
    const days = produced.filter((item) => item.day <= soldDay);
    return days.findLast((item) => item.day < today) ?? days.at(-1);
  };
  const months = new Set(
    soldDays.filter((day) => !productionFor(day)).map((day) => day.slice(0, 7)),
  );
  const averages = new Map(
    await Promise.all(
      [...months].map(async (month) => [month, await averageKitchenCost(month, today)] as const),
    ),
  );
  return (soldDay: string) => {
    const production = productionFor(soldDay);
    return production
      ? Math.round((costByDay.get(production.day) ?? 0) / production.portions)
      : (averages.get(soldDay.slice(0, 7)) ?? 0);
  };
}
