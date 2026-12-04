import { z } from "zod";
import { PERMISSIONS, USER_ROLES } from "@/lib/permissions";

const password = z
  .string()
  .min(6, "Password minimal 6 karakter")
  .max(72, "Password maksimal 72 karakter");

/**
 * Kunci idempotensi dikirim klien agar kirim ulang transaksi/pengeluaran tidak
 * mencatat data ganda. UUID (36 karakter) lolos; batas 8–128 memberi ruang
 * untuk format lain tanpa membuka kolom teks tak terbatas.
 */
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, "Kunci idempotensi minimal 8 karakter")
  .max(128, "Kunci idempotensi maksimal 128 karakter");

/** Opsional dan kosong dianggap tidak dikirim (kompatibel dengan klien lama). */
const optionalIdempotencyKey = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  idempotencyKeySchema.optional(),
);

export const loginSchema = z.object({
  identifier: z.string().trim().min(1, "Isi email, no. HP, atau username"),
  password: z.string().min(1, "Password wajib diisi"),
});

export const staffCreateSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(80),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(30)
    .regex(/^[a-zA-Z0-9._]+$/, "Username hanya boleh huruf, angka, titik, dan underscore"),
  email: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine((value) => !value || z.email().safeParse(value).success, "Format email tidak valid"),
  phone: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
  password,
  role: z.enum(USER_ROLES).default("STAFF_PENJUALAN"),
});

export const staffUpdateSchema = z.object({
  name: z.string().trim().min(2, "Nama minimal 2 karakter").max(80),
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(30)
    .regex(/^[a-zA-Z0-9._]+$/, "Username hanya boleh huruf, angka, titik, dan underscore"),
  email: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine((value) => !value || z.email().safeParse(value).success, "Format email tidak valid"),
  phone: z
    .string()
    .trim()
    .optional()
    .transform((value) => (value ? value : undefined)),
  password: z
    .string()
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine((value) => !value || value.length >= 6, "Password minimal 6 karakter"),
  isActive: z.boolean(),
  role: z.enum(USER_ROLES).optional(),
});

/** Payload `/admin/role`: daftar permission yang diberikan ke sebuah role. */
export const rolePermissionsUpdateSchema = z.object({
  permissions: z.array(z.enum(PERMISSIONS)),
});

export const branchSchema = z.object({
  name: z.string().trim().min(2, "Nama cabang minimal 2 karakter").max(60),
  address: z.string().trim().max(160, "Alamat maksimal 160 karakter").optional(),
});

export const branchUpdateSchema = branchSchema.extend({
  isActive: z.boolean(),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, "Nama produk minimal 2 karakter").max(80),
  category: z.enum(["Gorengan", "Snack", "Minuman", "Lainnya"]),
  sellPrice: z
    .number()
    .int("Harga harus bilangan bulat")
    .min(100, "Harga minimal Rp 100")
    .max(10_000_000, "Harga terlalu besar"),
  /** HPP opsional dan default 0 agar penambahan produk cepat oleh staff tetap valid. */
  hpp: z
    .number()
    .int("HPP harus bilangan bulat")
    .min(0, "HPP tidak boleh negatif")
    .max(10_000_000, "HPP terlalu besar")
    .default(0),
});

export const productUpdateSchema = productSchema.extend({
  isActive: z.boolean(),
});

export const openShiftSchema = z.object({
  branchId: z.uuid("Pilih cabang yang valid"),
  openingCash: z
    .number()
    .int("Modal kas harus bilangan bulat")
    .min(0, "Modal kas tidak boleh negatif")
    .max(500_000_000),
  items: z
    .array(
      z.object({
        productId: z.uuid("Produk tidak valid"),
        openingStock: z
          .number()
          .int("Stok harus bilangan bulat")
          .min(1, "Stok minimal 1")
          .max(100_000),
      }),
    )
    .min(1, "Tambahkan minimal satu produk")
    .max(100, "Maksimal 100 produk per shift"),
});

export const shiftExpenseSchema = z.object({
  categoryId: z.uuid("Pilih kategori pengeluaran"),
  description: z.string().trim().min(1, "Keterangan wajib diisi").max(200),
  amount: z
    .number()
    .int("Nominal harus bilangan bulat")
    .min(1, "Pengeluaran harus lebih dari Rp 0")
    .max(500_000_000),
  limitReason: z
    .string()
    .trim()
    .max(200, "Alasan maksimal 200 karakter")
    .optional()
    .transform((value) => (value ? value : undefined)),
  idempotencyKey: optionalIdempotencyKey,
});

export const expenseCategorySchema = z.object({
  name: z.string().trim().min(2, "Nama kategori minimal 2 karakter").max(40),
  maxAmount: z
    .number()
    .int("Batas nominal harus bilangan bulat")
    .min(1_000, "Batas nominal minimal Rp 1.000")
    .max(500_000_000)
    .nullable()
    .optional(),
  sortOrder: z.number().int().min(0).max(999).optional(),
});

export const expenseCategoryUpdateSchema = expenseCategorySchema.extend({
  isActive: z.boolean(),
});

/** Keputusan admin atas pengeluaran PENDING. Alasan wajib saat menolak. */
export const expenseReviewSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  })
  .refine((value) => value.decision === "APPROVED" || Boolean(value.note), {
    message: "Tulis alasan penolakan",
    path: ["note"],
  });

export const closeShiftSchema = z.object({
  closingCash: z
    .number()
    .int("Nominal kas harus bilangan bulat")
    .min(0, "Nominal kas tidak boleh negatif")
    .max(500_000_000),
  stockCounts: z
    .array(
      z.object({
        shiftStockId: z.uuid("Item stok tidak valid"),
        physicalStock: z
          .number()
          .int("Stok fisik harus bilangan bulat")
          .min(0, "Stok fisik tidak boleh negatif")
          .max(100_000),
      }),
    )
    .max(100)
    .optional(),
  notes: z.string().trim().max(500, "Catatan maksimal 500 karakter").optional(),
});

const reversalReason = z
  .string()
  .trim()
  .min(10, "Alasan minimal 10 karakter")
  .max(300, "Alasan maksimal 300 karakter");

/** Tanggal kalender `YYYY-MM-DD`; tanggal yang tidak ada (mis. 31 Feb) ditolak. */
const dateKey = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Format tanggal harus YYYY-MM-DD")
  .refine((value) => {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
      date.getUTCFullYear() === year &&
      date.getUTCMonth() === month - 1 &&
      date.getUTCDate() === day
    );
  }, "Tanggal tidak valid");

/** Catatan pemasukan/pengeluaran umum di luar shift (buku kas). */
export const financeEntrySchema = z.object({
  entryDate: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    dateKey.optional(),
  ),
  type: z.enum(["INCOME", "EXPENSE"]),
  category: z
    .string()
    .trim()
    .min(2, "Kategori minimal 2 karakter")
    .max(60, "Kategori maksimal 60 karakter"),
  branchId: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.uuid("Pilih cabang yang valid").nullable().optional(),
  ),
  paymentMethod: z.enum(["CASH", "TRANSFER", "QRIS"]).default("CASH"),
  amount: z
    .number()
    .int("Nominal harus bilangan bulat")
    .min(1, "Nominal harus lebih dari Rp 0")
    .max(500_000_000, "Nominal terlalu besar"),
  description: z
    .string()
    .trim()
    .min(2, "Keterangan minimal 2 karakter")
    .max(200, "Keterangan maksimal 200 karakter"),
  note: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.string().trim().max(500, "Catatan maksimal 500 karakter").nullable().optional(),
  ),
});

/** Alasan wajib saat admin membatalkan (void) catatan keuangan. */
export const voidFinanceEntrySchema = z.object({ reason: reversalReason });


/** Alasan wajib saat admin membuka kembali shift yang sudah ditutup (R03). */
export const shiftReopenSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat admin membuka kembali setoran yang sudah diverifikasi (R06). */
export const settlementReopenSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat admin membatalkan (void) transaksi penjualan (R02). */
export const voidSaleSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat admin membuka kembali keputusan pengeluaran (R04). */
export const expenseReviewReopenSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat admin membuka kembali rekonsiliasi QRIS (R05). */
export const qrisReviewReopenSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat pengeluaran PENDING dibatalkan (R07). */
export const expenseCancelSchema = z.object({ reason: reversalReason });

/** Alasan wajib saat shift yang salah dibuka dibatalkan (R08). */
export const shiftCancelSchema = z.object({ reason: reversalReason });

/** Admin menutup paksa shift yang masih OPEN (AUDIT F05). */
export const forceCloseShiftSchema = closeShiftSchema.extend({
  reason: reversalReason,
});

/** Verifikasi setoran kas aktual & serah-terima shift oleh admin (L13, AUDIT F04). */
export const settlementReviewSchema = z.object({
  actualSettlement: z
    .number()
    .int("Nominal setoran harus bilangan bulat")
    .min(0, "Nominal setoran tidak boleh negatif")
    .max(500_000_000),
  note: z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
});

export const transactionSchema = z.object({
  items: z
    .array(
      z.object({
        shiftStockId: z.uuid("Produk tidak valid"),
        quantity: z
          .number()
          .int()
          .min(1, "Jumlah minimal 1")
          .max(999, "Jumlah terlalu banyak"),
      }),
    )
    .min(1, "Keranjang masih kosong")
    .max(50, "Maksimal 50 jenis produk per transaksi"),
  paymentMethod: z.enum(["CASH", "QRIS"], "Metode pembayaran tidak valid"),
  cashReceived: z
    .number()
    .int("Nominal harus bilangan bulat")
    .min(0, "Nominal tidak boleh negatif")
    .max(500_000_000),
  qrisReference: z
    .string()
    .trim()
    .max(64, "Nomor referensi maksimal 64 karakter")
    .optional()
    .transform((value) => (value ? value : undefined))
    .refine(
      (value) => !value || /^[a-zA-Z0-9._\-/: ]+$/.test(value),
      "Nomor referensi hanya boleh huruf, angka, spasi, dan tanda . - _ / :",
    ),
  note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  idempotencyKey: optionalIdempotencyKey,
});

/** Keputusan admin atas rekonsiliasi transaksi QRIS (L12, AUDIT F03). */
export const qrisReviewSchema = z
  .object({
    decision: z.enum(["VERIFIED", "DISPUTED"]),
    reference: z
      .string()
      .trim()
      .max(64, "Nomor referensi maksimal 64 karakter")
      .optional()
      .transform((value) => (value ? value : undefined))
      .refine(
        (value) => !value || /^[a-zA-Z0-9._\-/: ]+$/.test(value),
        "Nomor referensi hanya boleh huruf, angka, spasi, dan tanda . - _ / :",
      ),
    note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  })
  .refine((value) => value.decision === "VERIFIED" || Boolean(value.note), {
    message: "Tulis alasan selisih / dana tidak masuk",
    path: ["note"],
  });

export type FieldErrors = Record<string, string>;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string | undefined | null): value is string {
  return Boolean(value && UUID_PATTERN.test(value));
}

export function fieldErrorsFrom(error: z.ZodError): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}
