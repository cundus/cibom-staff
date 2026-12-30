import { z } from "zod";

export const KITCHEN_COST_CATEGORIES = ["GAJI", "LISTRIK", "SEWA", "LAINNYA"] as const;
export type KitchenCostCategory = (typeof KITCHEN_COST_CATEGORIES)[number];

export const KITCHEN_COST_LABELS: Record<KitchenCostCategory, string> = {
  GAJI: "Gaji karyawan",
  LISTRIK: "Listrik & air",
  SEWA: "Sewa rumah / tempat",
  LAINNYA: "Biaya lain",
};

type CostRate = { monthlyAmount: number; dailyAmount: number; workDays: number };

/** Biaya sebulan: bagian bulanan ditambah uang harian × hari kerja. */
export function monthlyCost(rate: CostRate) {
  return rate.monthlyAmount + rate.dailyAmount * rate.workDays;
}

/**
 * Biaya dapur per porsi: biaya sebulan dibagi hari produksi, lalu dibagi porsi
 * sehari. `null` bila porsinya belum diketahui.
 */
export function kitchenCostPerPortion(
  totalCost: number,
  productionDays: number,
  dailyPortions: number,
) {
  if (totalCost === 0) return 0;
  return dailyPortions > 0
    ? Math.round(totalCost / productionDays / dailyPortions)
    : null;
}

const money = z
  .number("Isi angka")
  .int("Nominal harus bilangan bulat")
  .min(0, "Nominal tidak boleh minus");
const month = z
  .string()
  .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Pilih bulan yang benar");

export const kitchenCostSchema = z
  .object({
    id: z.uuid().optional(),
    category: z.enum(KITCHEN_COST_CATEGORIES, "Pilih jenis biaya"),
    name: z.string().trim().min(2, "Nama minimal 2 huruf").max(80),
    monthlyAmount: money.max(500_000_000, "Nominal terlalu besar"),
    dailyAmount: money.max(1_000_000, "Uang harian paling besar Rp1.000.000"),
    workDays: z
      .number("Isi hari kerja")
      .int("Hari kerja harus bilangan bulat")
      .min(0)
      .max(31, "Hari kerja paling banyak 31"),
    startMonth: month,
  })
  .refine((value) => value.dailyAmount === 0 || value.workDays > 0, {
    message: "Isi berapa hari kerja sebulan",
    path: ["workDays"],
  })
  .refine((value) => value.id || monthlyCost(value) > 0, {
    message: "Isi nominalnya",
    path: ["monthlyAmount"],
  });

export const kitchenSettingsSchema = z.object({
  productionDays: z
    .number("Isi hari produksi")
    .int("Hari produksi harus bilangan bulat")
    .min(1, "Hari produksi minimal 1")
    .max(31, "Hari produksi paling banyak 31"),
  /** Kosong berarti dihitung otomatis. */
  dailyPortions: z
    .number("Isi angka")
    .int("Porsi harus bilangan bulat")
    .min(1, "Porsi minimal 1")
    .max(1_000_000, "Porsi terlalu besar")
    .nullable(),
});

export const kitchenPriceSchema = z.object({
  margin: money.max(1_000_000, "Untung paling besar Rp1.000.000"),
  items: z
    .array(
      z.object({
        productId: z.uuid("Menu tidak valid"),
        /** Modal yang dilihat owner; ditolak bila sudah berubah. */
        modal: money,
      }),
    )
    .min(1, "Pilih menunya")
    .max(200),
});

export type KitchenCostInput = z.infer<typeof kitchenCostSchema>;
export type KitchenSettingsInput = z.infer<typeof kitchenSettingsSchema>;
export type KitchenPriceInput = z.infer<typeof kitchenPriceSchema>;
