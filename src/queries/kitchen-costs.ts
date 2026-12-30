import { and, asc, desc, eq, gte, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  kitchenCostRates,
  kitchenCosts,
  kitchenPrices,
  kitchenSettings,
  productionBatches,
  products,
  transactionItems,
  transactions,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import {
  kitchenCostPerPortion,
  monthlyCost,
  type KitchenCostCategory,
} from "@/lib/kitchen-costs";
import { countedTransaction } from "./shared";

const DAY_MS = 86_400_000;
/** Rentang rata-rata porsi: cukup baru, dan memuat dua kali tiap hari. */
const AVERAGE_DAYS = 14;
/** Catatan produksi dipakai sebagai pembagi setelah cukup sering diisi. */
const MIN_PRODUCTION_DAYS = 7;

/** Biaya dapur beserta nominal yang berlaku pada `month` (`YYYY-MM`). */
async function listKitchenCosts(month: string) {
  const [costs, rates] = await Promise.all([
    db.select().from(kitchenCosts).orderBy(asc(kitchenCosts.name)),
    db
      .select({
        costId: kitchenCostRates.costId,
        startMonth: kitchenCostRates.startMonth,
        monthlyAmount: kitchenCostRates.monthlyAmount,
        dailyAmount: kitchenCostRates.dailyAmount,
        workDays: kitchenCostRates.workDays,
      })
      .from(kitchenCostRates)
      .orderBy(desc(kitchenCostRates.startMonth)),
  ]);
  return costs.map((cost) => {
    const own = rates.filter((rate) => rate.costId === cost.id);
    const current = own.find((rate) => rate.startMonth <= month) ?? null;
    return {
      id: cost.id,
      category: cost.category as KitchenCostCategory,
      name: cost.name,
      rates: own,
      current,
      total: current ? monthlyCost(current) : 0,
    };
  });
}

/** Biaya dapur satu hari produksi, memakai nominal bulan tanggal itu. */
function kitchenCostOnDay(
  costs: Awaited<ReturnType<typeof listKitchenCosts>>,
  day: string,
  productionDays: number,
) {
  const month = day.slice(0, 7);
  const total = costs.reduce((sum, cost) => {
    const rate = cost.rates.find((item) => item.startMonth <= month);
    return sum + (rate ? monthlyCost(rate) : 0);
  }, 0);
  return Math.round(total / productionDays);
}

/** Biaya dapur untuk tiap tanggal `YYYY-MM-DD`. Hanya untuk owner. */
export async function getKitchenCostByDay(days: readonly string[]) {
  const [costs, [settings]] = await Promise.all([
    listKitchenCosts(jakartaDateKey().slice(0, 7)),
    db.select().from(kitchenSettings).limit(1),
  ]);
  const productionDays = settings?.productionDays ?? 30;
  return new Map(
    days.map((day) => [day, kitchenCostOnDay(costs, day, productionDays)]),
  );
}

export type KitchenCostRow = Awaited<ReturnType<typeof listKitchenCosts>>[number];

/** Rata-rata porsi terjual sehari pada hari yang ada penjualannya. */
async function averageDailySold(from: Date, to: Date) {
  const [row] = await db
    .select({
      qty: sql<number>`coalesce(sum(${transactionItems.quantity}), 0)`.mapWith(
        Number,
      ),
      days: sql<number>`count(distinct (${transactions.createdAt} at time zone 'Asia/Jakarta')::date)`.mapWith(
        Number,
      ),
    })
    .from(transactionItems)
    .innerJoin(transactions, eq(transactions.id, transactionItems.transactionId))
    .where(
      and(
        countedTransaction,
        gte(transactions.createdAt, from),
        lt(transactions.createdAt, to),
      ),
    );
  return row && row.days > 0 ? Math.round(row.qty / row.days) : 0;
}

/** Hasil Catat produksi per hari, tanpa retur gerobak; terbaru dulu. */
async function listProductionDays(from: Date) {
  const day = sql<string>`to_char(${productionBatches.productionDate} at time zone 'Asia/Jakarta', 'YYYY-MM-DD')`;
  return db
    .select({
      day,
      portions: sql<number>`sum(${productionBatches.qtyProduced})`.mapWith(Number),
      materialCost:
        sql<number>`sum(${productionBatches.qtyProduced}::bigint * ${productionBatches.unitHpp})`.mapWith(
          Number,
        ),
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.status, "ACTIVE"),
        isNull(productionBatches.sourceShiftId),
        gte(productionBatches.productionDate, from),
      ),
    )
    .groupBy(sql`1`)
    .orderBy(desc(sql`1`));
}

/**
 * Modal dapur per porsi: bahan (HPP produk) + biaya dapur sehari dibagi porsi
 * sehari. Biaya dapur tidak pernah ditulis ke HPP produk karena laporan
 * laba akan memotongnya dua kali.
 */
export async function getKitchenPricing() {
  const today = jakartaDateKey();
  const month = today.slice(0, 7);
  const to = new Date(`${today}T00:00:00+07:00`);
  const from = new Date(to.getTime() - AVERAGE_DAYS * DAY_MS);
  const [costs, dailySold, productionDayRows, [settings], menuRows] = await Promise.all([
    listKitchenCosts(month),
    averageDailySold(from, to),
    listProductionDays(from),
    db.select().from(kitchenSettings).limit(1),
    db
      .select({
        id: products.id,
        name: products.name,
        sellPrice: products.sellPrice,
        materialCost: products.hpp,
        margin: kitchenPrices.margin,
        price: kitchenPrices.price,
      })
      .from(products)
      .leftJoin(kitchenPrices, eq(kitchenPrices.productId, products.id))
      .where(eq(products.isActive, true))
      .orderBy(asc(products.name)),
  ]);
  const totalCost = costs.reduce((sum, cost) => sum + cost.total, 0);
  const productionDays = settings?.productionDays ?? 30;
  const manualPortions = settings?.dailyPortions ?? null;
  // Hari ini belum selesai, jadi tidak ikut rata-rata.
  const finished = productionDayRows.filter((row) => row.day < today);
  const fromProduction = finished.length >= MIN_PRODUCTION_DAYS;
  const estimatedPortions = fromProduction
    ? Math.round(
        finished.reduce((sum, row) => sum + row.portions, 0) / finished.length,
      )
    : dailySold;
  const dailyPortions = manualPortions ?? estimatedPortions;
  const costPerPortion = kitchenCostPerPortion(
    totalCost,
    productionDays,
    dailyPortions,
  );
  return {
    month,
    costs,
    totalCost,
    productionDays,
    dailyCost: Math.round(totalCost / productionDays),
    estimatedPortions,
    fromProduction,
    manualPortions,
    dailyPortions,
    costPerPortion,
    /** Modal nyata tiap hari produksi, memakai biaya bulan itu. */
    days: productionDayRows.map((row) => {
      const kitchenCost = kitchenCostOnDay(costs, row.day, productionDays);
      return {
        ...row,
        kitchenCost,
        modal: Math.round((row.materialCost + kitchenCost) / row.portions),
      };
    }),
    menus: menuRows.map((menu) => ({
      ...menu,
      /** `null` selama biaya dapur per porsi belum bisa dihitung. */
      modal: costPerPortion === null ? null : menu.materialCost + costPerPortion,
    })),
  };
}

export type KitchenPricing = Awaited<ReturnType<typeof getKitchenPricing>>;
export type KitchenMenuRow = KitchenPricing["menus"][number];
