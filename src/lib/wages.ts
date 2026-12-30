import { z } from "zod";

/** Kategori pengeluaran yang hanya diisi lewat daftar uang harian per nama. */
export const WAGE_CATEGORY_NAME = "Uang harian";

/** Tanpa tarif, nominal tetap dibatasi supaya kelebihan nol tidak lolos. */
export const WAGE_MAX_WITHOUT_RATE = 200_000;

/** Nominal lebih dari sekian kali tarif pasti salah ketik (mis. 700.000). */
export const WAGE_MAX_RATE_MULTIPLE = 3;

export function isWageCategoryName(name: string) {
  return name.trim().toLowerCase() === WAGE_CATEGORY_NAME.toLowerCase();
}

/** Keterangan seperti "Harian Adi" di kategori lain. "Iuran harian" bukan upah. */
export function looksLikeDailyWage(description: string) {
  const text = description.toLowerCase().replace(/\biuran\s+harian\b/g, "");
  return /\b(harian|hairan|upah|gaji|gajih)\b/.test(text);
}

export function maxWageAmount(rate: number | null) {
  return rate ? rate * WAGE_MAX_RATE_MULTIPLE : WAGE_MAX_WITHOUT_RATE;
}

const dateKey = z.iso.date("Pilih tanggal yang benar");
const money = z
  .number("Isi angka")
  .int("Nominal harus bilangan bulat")
  .min(0, "Nominal tidak boleh minus");

/** Staff menandai uang harian seseorang: diambil atau tidak. */
export const shiftWageSchema = z
  .object({
    personId: z.uuid().optional(),
    staffId: z.uuid().optional(),
    taken: z.boolean(),
    /** Kosong berarti sesuai tarif. */
    amount: money.min(1, "Isi nominalnya").optional(),
    reason: z.string().trim().max(200, "Alasan maksimal 200 karakter").optional(),
  })
  .refine((value) => Boolean(value.personId) !== Boolean(value.staffId), {
    message: "Pilih satu nama",
    path: ["personId"],
  });

/** Owner mengatur tarif: orang lama, akun staff, atau nama tanpa akun. */
export const wagePersonSchema = z
  .object({
    personId: z.uuid().optional(),
    staffId: z.uuid().optional(),
    name: z.string().trim().min(2, "Nama minimal 2 huruf").max(80).optional(),
    dailyAmount: money.max(1_000_000, "Uang harian paling besar Rp1.000.000"),
    monthlyAmount: money.max(50_000_000, "Gaji bulanan paling besar Rp50.000.000"),
    startDate: dateKey,
    isActive: z.boolean().default(true),
  })
  .refine((value) => value.personId || value.staffId || value.name, {
    message: "Isi namanya",
    path: ["name"],
  });
