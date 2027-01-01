import { and, asc, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  doughBatches,
  doughs,
  productionBatchMaterials,
  productionBatches,
  products,
  rawMaterials,
  users,
} from "@/db/schema";
import { jakartaDateKey, jakartaRange } from "@/lib/format";
import { getKitchenCostByDay } from "./kitchen-costs";
import { sourceClause } from "./production-batches";

type MaterialUse = {
  id: string;
  name: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  qtyUsed: number;
  cost: number;
  /** Ada pemakaian yang dicatat saat harga barangnya masih nol. */
  unpriced: boolean;
};

type ReportOutput = {
  batchId: string;
  batchCode: string;
  productId: string;
  productName: string;
  produced: number;
  rejected: number;
  remaining: number;
  materialCost: number;
  unitHpp: number;
};

/** Satu kali "Catat produksi": satu adonan beserta semua menu hasilnya. */
type ReportRecord = {
  id: string;
  name: string;
  createdAt: string;
  createdByName: string | null;
  note: string | null;
  voided: { byName: string | null; reason: string | null } | null;
  outputs: ReportOutput[];
  materials: MaterialUse[];
  produced: number;
  materialCost: number;
};

type Totals = {
  produced: number;
  rejected: number;
  materialCost: number;
  /** Porsi dari menu tanpa adonan; bahannya tidak tercatat. */
  uncostedPortions: number;
  /** `null` bila pembaca bukan owner. */
  kitchenCost: number | null;
};

function mergeMaterials(lists: MaterialUse[][]) {
  const byId = new Map<string, MaterialUse>();
  for (const item of lists.flat()) {
    const current = byId.get(item.id);
    byId.set(
      item.id,
      current
        ? {
            ...current,
            qtyUsed: current.qtyUsed + item.qtyUsed,
            cost: current.cost + item.cost,
            unpriced: current.unpriced || item.unpriced,
          }
        : item,
    );
  }
  return [...byId.values()].sort(
    (a, b) => b.cost - a.cost || a.name.localeCompare(b.name, "id"),
  );
}

/** Modal bahan per porsi; `null` bila belum ada porsi yang bahannya tercatat. */
function materialPerPortion(totals: Totals) {
  const costed = totals.produced - totals.uncostedPortions;
  return costed > 0 ? Math.round(totals.materialCost / costed) : null;
}

/** Biaya dapur dibagi semua porsi, termasuk yang bahannya tidak dicatat. */
function kitchenPerPortion(totals: Totals) {
  return totals.kitchenCost !== null && totals.produced > 0
    ? Math.round(totals.kitchenCost / totals.produced)
    : null;
}

/**
 * Bahan ditambah biaya dapur per porsi; `null` bila salah satunya belum ada.
 * Dijumlah dari dua angka yang sudah dibulatkan supaya cocok dengan layar.
 */
function fullPerPortion(totals: Totals) {
  const material = materialPerPortion(totals);
  const kitchen = kitchenPerPortion(totals);
  return material === null || kitchen === null ? null : material + kitchen;
}

/** Jumlahkan hasil per menu; biaya dapur dibagi menurut porsi hari itu. */
function summarizeMenus(
  days: (Totals & { records: ReportRecord[] })[],
) {
  const menus = new Map<string, Totals & { id: string; name: string }>();
  for (const day of days) {
    for (const record of day.records) {
      if (record.voided) continue;
      for (const output of record.outputs) {
        const menu = menus.get(output.productId) ?? {
          id: output.productId,
          name: output.productName,
          produced: 0,
          rejected: 0,
          materialCost: 0,
          uncostedPortions: 0,
          kitchenCost: day.kitchenCost === null ? null : 0,
        };
        menu.produced += output.produced;
        menu.rejected += output.rejected;
        menu.materialCost += output.materialCost;
        if (record.materials.length === 0) {
          menu.uncostedPortions += output.produced;
        }
        if (menu.kitchenCost !== null && day.kitchenCost && day.produced > 0) {
          menu.kitchenCost += (day.kitchenCost * output.produced) / day.produced;
        }
        menus.set(output.productId, menu);
      }
    }
  }
  return [...menus.values()]
    .map((menu) => ({
      ...menu,
      materialPerPortion: materialPerPortion(menu),
      kitchenPerPortion: kitchenPerPortion(menu),
      fullPerPortion: fullPerPortion(menu),
    }))
    .sort(
      (a, b) => b.produced - a.produced || a.name.localeCompare(b.name, "id"),
    );
}

/**
 * Laporan produksi per hari, tanpa retur gerobak. Modal memakai harga bahan
 * yang disimpan saat produksi dicatat, jadi tidak berubah bila harga naik.
 * Catatan yang dibatalkan tetap tampil tetapi tidak ikut dijumlah.
 */
export async function getProductionReport({
  fromKey,
  toKey,
  includeKitchenCost,
}: {
  fromKey: string;
  toKey: string;
  /** Biaya dapur memuat gaji, jadi hanya untuk owner. */
  includeKitchenCost: boolean;
}) {
  const { from, to } = jakartaRange(fromKey, toKey);
  const createdBy = alias(users, "report_created_by");
  const voidedBy = alias(users, "report_voided_by");
  const rows = await db
    .select({
      id: productionBatches.id,
      batchCode: productionBatches.batchCode,
      productId: products.id,
      productName: products.name,
      productionDate: productionBatches.productionDate,
      produced: productionBatches.qtyProduced,
      rejected: productionBatches.qtyRejected,
      remaining: productionBatches.qtyRemaining,
      materialCost: productionBatches.totalMaterialCost,
      unitHpp: productionBatches.unitHpp,
      note: productionBatches.note,
      status: productionBatches.status,
      voidReason: productionBatches.voidReason,
      voidedByName: voidedBy.name,
      createdByName: createdBy.name,
      createdAt: productionBatches.createdAt,
      doughBatchId: productionBatches.doughBatchId,
      doughName: doughs.name,
    })
    .from(productionBatches)
    .innerJoin(products, eq(products.id, productionBatches.productId))
    .leftJoin(doughBatches, eq(doughBatches.id, productionBatches.doughBatchId))
    .leftJoin(doughs, eq(doughs.id, doughBatches.doughId))
    .leftJoin(createdBy, eq(createdBy.id, productionBatches.createdById))
    .leftJoin(voidedBy, eq(voidedBy.id, productionBatches.voidedById))
    .where(
      and(
        sourceClause("PRODUCTION"),
        gte(productionBatches.productionDate, from),
        lte(productionBatches.productionDate, to),
      ),
    )
    .orderBy(desc(productionBatches.createdAt), asc(products.name));

  const materialRows =
    rows.length > 0
      ? await db
          .select({
            batchId: productionBatchMaterials.batchId,
            id: rawMaterials.id,
            name: rawMaterials.name,
            purchaseUnit: rawMaterials.purchaseUnit,
            usageUnit: rawMaterials.usageUnit,
            conversionFactor: rawMaterials.conversionFactor,
            qtyUsed: productionBatchMaterials.qtyUsed,
            cost: productionBatchMaterials.totalCost,
            unitCostCents: productionBatchMaterials.unitCostCents,
          })
          .from(productionBatchMaterials)
          .innerJoin(
            rawMaterials,
            eq(rawMaterials.id, productionBatchMaterials.rawMaterialId),
          )
          .where(
            inArray(
              productionBatchMaterials.batchId,
              rows.map((row) => row.id),
            ),
          )
      : [];
  const materialsByBatch = new Map<string, MaterialUse[]>();
  for (const { batchId, unitCostCents, ...item } of materialRows) {
    const list = materialsByBatch.get(batchId) ?? [];
    list.push({ ...item, unpriced: unitCostCents === 0 });
    materialsByBatch.set(batchId, list);
  }

  const days = new Map<string, Map<string, typeof rows>>();
  for (const row of rows) {
    const day = jakartaDateKey(row.productionDate);
    const records = days.get(day) ?? new Map<string, typeof rows>();
    const recordId = row.doughBatchId ?? row.id;
    records.set(recordId, [...(records.get(recordId) ?? []), row]);
    days.set(day, records);
  }

  const activeDays = [
    ...new Set(
      rows
        .filter((row) => row.status === "ACTIVE")
        .map((row) => jakartaDateKey(row.productionDate)),
    ),
  ];
  const kitchenCosts = includeKitchenCost
    ? await getKitchenCostByDay(activeDays)
    : null;

  const reportDays = [...days]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([day, recordMap]) => {
      const records = [...recordMap].map(([id, batches]): ReportRecord => {
        const first = batches[0];
        return {
          id,
          name: first.doughName ?? first.productName,
          createdAt: first.createdAt.toISOString(),
          createdByName: first.createdByName,
          note: first.note,
          voided:
            first.status === "VOID"
              ? { byName: first.voidedByName, reason: first.voidReason }
              : null,
          outputs: batches.map((batch) => ({
            batchId: batch.id,
            batchCode: batch.batchCode,
            productId: batch.productId,
            productName: batch.productName,
            produced: batch.produced,
            rejected: batch.rejected,
            remaining: batch.remaining,
            materialCost: batch.materialCost,
            unitHpp: batch.unitHpp,
          })),
          materials: mergeMaterials(
            batches.map((batch) => materialsByBatch.get(batch.id) ?? []),
          ),
          produced: batches.reduce((sum, batch) => sum + batch.produced, 0),
          materialCost: batches.reduce(
            (sum, batch) => sum + batch.materialCost,
            0,
          ),
        };
      });
      const active = records.filter((record) => !record.voided);
      const outputs = active.flatMap((record) => record.outputs);
      const totals: Totals = {
        produced: outputs.reduce((sum, item) => sum + item.produced, 0),
        rejected: outputs.reduce((sum, item) => sum + item.rejected, 0),
        materialCost: outputs.reduce((sum, item) => sum + item.materialCost, 0),
        uncostedPortions: active
          .filter((record) => record.materials.length === 0)
          .reduce((sum, record) => sum + record.produced, 0),
        kitchenCost: kitchenCosts && (kitchenCosts.get(day) ?? 0),
      };
      return {
        day,
        ...totals,
        materialPerPortion: materialPerPortion(totals),
        kitchenPerPortion: kitchenPerPortion(totals),
        fullPerPortion: fullPerPortion(totals),
        unpricedNames: mergeMaterials(active.map((record) => record.materials))
          .filter((item) => item.unpriced)
          .map((item) => item.name),
        menus: summarizeMenus([{ ...totals, records }]),
        records,
      };
    });

  const totals = reportDays.reduce<Totals>(
    (sum, day) => ({
      produced: sum.produced + day.produced,
      rejected: sum.rejected + day.rejected,
      materialCost: sum.materialCost + day.materialCost,
      uncostedPortions: sum.uncostedPortions + day.uncostedPortions,
      kitchenCost:
        sum.kitchenCost === null || day.kitchenCost === null
          ? null
          : sum.kitchenCost + day.kitchenCost,
    }),
    {
      produced: 0,
      rejected: 0,
      materialCost: 0,
      uncostedPortions: 0,
      kitchenCost: includeKitchenCost ? 0 : null,
    },
  );

  return {
    days: reportDays,
    menus: summarizeMenus(reportDays),
    productionDayCount: activeDays.length,
    totals: {
      ...totals,
      materialPerPortion: materialPerPortion(totals),
      kitchenPerPortion: kitchenPerPortion(totals),
      fullPerPortion: fullPerPortion(totals),
    },
  };
}

export type ProductionReport = Awaited<ReturnType<typeof getProductionReport>>;
export type ProductionReportMenu = ProductionReport["menus"][number];
export type ProductionReportDay = ProductionReport["days"][number];
