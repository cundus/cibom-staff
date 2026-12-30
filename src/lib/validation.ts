import { z } from "zod";
import {
  CLOCK_PATTERN,
  LATE_TOLERANCE_OPTIONS,
  LOCATION_ISSUES,
} from "@/lib/attendance";
import { isFinanceCategory } from "@/lib/finance-categories";
import { isAllowedPushEndpoint } from "@/lib/push-endpoint";
import { jakartaDateKey, PRODUCT_CATEGORIES } from "@/lib/format";
import {
  RAW_MATERIAL_CATEGORIES,
  RAW_MATERIAL_USED_IN,
  STOCK_LOCATIONS,
} from "@/lib/inventory";
import { normalizePhone } from "@/lib/normalize";
import { DEFAULT_INITIAL_PASSWORD } from "@/lib/password";
import { PERMISSIONS, USER_ROLES } from "@/lib/permissions";
import { MOVE_REASONS } from "@/lib/schedule";
import { isProofKeyInFolder, type ProofFolder } from "@/lib/proof-image";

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

/**
 * Key foto bukti opsional; string kosong dianggap tidak dikirim. Folder
 * dikunci agar foto QRIS tidak bisa dipakai sebagai struk pengeluaran.
 */
function optionalProofKey(folder: ProofFolder, message: string) {
  return z.preprocess(
    (value) =>
      typeof value === "string" && value.trim().length === 0 ? undefined : value,
    z
      .string()
      .trim()
      .refine((value) => isProofKeyInFolder(value, folder), message)
      .optional(),
  );
}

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

/** Pendaftaran karyawan dari form publik (tanpa login). */
export const staffRegistrationCreateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Nama minimal 2 karakter")
    .max(80, "Nama maksimal 80 karakter"),
  phone: z
    .string()
    .trim()
    .min(8, "Nomor HP minimal 8 karakter")
    .max(20, "Nomor HP maksimal 20 karakter")
    .refine(
      (value) => normalizePhone(value) !== null,
      "Gunakan nomor HP Indonesia yang valid, mis. 081234567890.",
    ),
  email: z
    .string()
    .trim()
    .min(1, "Email wajib diisi")
    .refine(
      (value) => z.email().safeParse(value).success,
      "Format email tidak valid",
    ),
});

/** Admin/Owner memverifikasi pendaftar menjadi akun staff. */
export const staffRegistrationApproveSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username minimal 3 karakter")
    .max(30, "Username maksimal 30 karakter")
    .regex(
      /^[a-zA-Z0-9._]+$/,
      "Username hanya boleh huruf, angka, titik, dan underscore",
    ),
  role: z.enum(USER_ROLES).default("STAFF_PENJUALAN"),
});

/** Admin/Owner menolak pendaftaran dengan alasan yang terlihat oleh pendaftar. */
export const staffRegistrationRejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Alasan penolakan minimal 3 karakter")
    .max(300, "Alasan penolakan maksimal 300 karakter"),
});

/** Ganti password mandiri; password awal (123456) tidak boleh dipakai lagi. */
export const changePasswordSchema = z
  .object({
    newPassword: password,
    confirmPassword: z
      .string()
      .min(1, "Konfirmasi password wajib diisi"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "Konfirmasi password tidak cocok.",
    path: ["confirmPassword"],
  })
  .refine((data) => data.newPassword !== DEFAULT_INITIAL_PASSWORD, {
    message: "Password baru tidak boleh sama dengan password awal (123456).",
    path: ["newPassword"],
  });

export const businessUnitCodeSchema = z
  .string()
  .trim()
  .min(2, "Kode minimal 2 karakter")
  .max(32, "Kode maksimal 32 karakter")
  .transform((value) => value.toUpperCase().replace(/[\s]+/g, "_"))
  .refine(
    (value) => /^[A-Z0-9_-]+$/.test(value),
    "Kode hanya boleh huruf, angka, garis bawah (_), dan tanda hubung (-)",
  );

export const businessUnitSchema = z.object({
  code: businessUnitCodeSchema,
  name: z
    .string()
    .trim()
    .min(2, "Nama unit usaha minimal 2 karakter")
    .max(80, "Nama unit usaha maksimal 80 karakter"),
  sortOrder: z
    .number()
    .int("Urutan tampil harus bilangan bulat")
    .min(0, "Urutan tampil minimal 0")
    .max(9_999, "Urutan tampil maksimal 9999")
    .default(0),
});

export const businessUnitUpdateSchema = businessUnitSchema.extend({
  isActive: z.boolean(),
});

/** UUID unit usaha opsional; string kosong dianggap tidak dipilih. */
const optionalBusinessUnitId = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.uuid("Pilih unit usaha yang valid").optional(),
);

export const branchSchema = z.object({
  name: z.string().trim().min(2, "Nama cabang minimal 2 karakter").max(60),
  address: z.string().trim().max(160, "Alamat maksimal 160 karakter").optional(),
  /**
   * Opsional di skema untuk kompatibilitas klien lama; form admin selalu
   * mengirimnya. Service membuat cabang tanpa unit usaha sebagai CIMOL.
   */
  businessUnitId: optionalBusinessUnitId,
});

const branchHours = z
  .object({
    openTime: z.string().regex(CLOCK_PATTERN, "Jam buka tidak valid"),
    closeTime: z.string().regex(CLOCK_PATTERN, "Jam tutup tidak valid"),
  })
  .refine((value) => value.openTime !== value.closeTime, {
    message: "Jam buka dan jam tutup tidak boleh sama",
    path: ["closeTime"],
  });

export const branchUpdateSchema = branchSchema.extend({
  isActive: z.boolean(),
  /** Staff yang boleh bergabung ke shift cabang ini; kosong = tidak diubah. */
  joinStaffIds: z.array(z.uuid("Staff tidak valid")).max(100).optional(),
  /** Jam buka dan tutup; `null` = dikosongkan, tidak dikirim = tidak diubah. */
  hours: branchHours.nullable().optional(),
});

/** Teks form kosong dianggap tidak diisi. */
const formNumber = (min: number, max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : undefined,
    z.number().min(min).max(max).optional(),
  );

/**
 * Isian absen (multipart). Lokasi yang tidak masuk akal tidak menggagalkan
 * absen; service menyimpannya sebagai lokasi tidak terbaca.
 */
export const attendanceSchema = z.object({
  kind: z.enum(["IN", "OUT"]),
  photoIssue: z.string().trim().max(200, "Alasan maksimal 200 karakter").optional(),
  latitude: formNumber(-90, 90).catch(undefined),
  longitude: formNumber(-180, 180).catch(undefined),
  accuracy: formNumber(0, 1_000_000).catch(undefined),
  locationIssue: z.enum(LOCATION_ISSUES).optional().catch(undefined),
});

export const productSchema = z.object({
  name: z.string().trim().min(2, "Nama produk minimal 2 karakter").max(80),
  category: z.enum(PRODUCT_CATEGORIES),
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
  /** `null` / kosong berarti produk bersama lintas unit usaha. */
  businessUnitId: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.uuid("Pilih unit usaha yang valid").nullable().optional(),
  ),
});

export const productUpdateSchema = productSchema.extend({
  /** Tidak dikirim berarti tetap; jangan jadi 0 karena bisa hasil adonan. */
  hpp: productSchema.shape.hpp.unwrap().optional(),
  isActive: z.boolean(),
});

/** Catatan pengajuan master opsional; string kosong dianggap tidak dikirim. */
const optionalMasterNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
);

/**
 * Pengajuan produk/cabang baru dari staff (H08). Harga jual pada pengajuan
 * hanya estimasi (`>= 0`); Admin dapat mengoreksi saat menyetujui.
 */
export const masterRequestCreateSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("PRODUCT"),
    name: z.string().trim().min(2, "Nama produk minimal 2 karakter").max(80),
    category: z.enum(PRODUCT_CATEGORIES),
    sellPrice: z
      .number()
      .int("Harga harus bilangan bulat")
      .min(0, "Harga tidak boleh negatif")
      .max(10_000_000, "Harga terlalu besar"),
    /** `null` berarti produk bersama lintas unit usaha. */
    businessUnitId: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? null : value,
      z.uuid("Pilih unit usaha yang valid").nullable().optional(),
    ),
    note: optionalMasterNote,
  }),
  z.object({
    type: z.literal("BRANCH"),
    name: z.string().trim().min(2, "Nama cabang minimal 2 karakter").max(60),
    address: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.string().trim().max(160, "Alamat maksimal 160 karakter").optional(),
    ),
    /** Bila kosong, service memakai unit usaha CIMOL. */
    businessUnitId: optionalBusinessUnitId,
    note: optionalMasterNote,
  }),
]);

/**
 * Keputusan Admin atas pengajuan master. Untuk APPROVED, field nama/harga/
 * alamat boleh dikoreksi dan field yang tidak dikirim memakai isian staff.
 * Untuk REJECTED, alasan wajib minimal 3 karakter.
 */
export const masterRequestReviewSchema = z
  .object({
    decision: z.enum(["APPROVED", "REJECTED"]),
    name: z
      .string()
      .trim()
      .min(2, "Nama minimal 2 karakter")
      .max(80, "Nama maksimal 80 karakter")
      .optional(),
    category: z.enum(PRODUCT_CATEGORIES).optional(),
    sellPrice: z
      .number()
      .int("Harga harus bilangan bulat")
      .min(0, "Harga tidak boleh negatif")
      .max(10_000_000, "Harga terlalu besar")
      .optional(),
    hpp: z
      .number()
      .int("HPP harus bilangan bulat")
      .min(0, "HPP tidak boleh negatif")
      .max(10_000_000, "HPP terlalu besar")
      .optional(),
    /** Untuk BRANCH kosong berarti CIMOL; untuk PRODUCT `null` = produk bersama. */
    businessUnitId: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? null : value,
      z.uuid("Pilih unit usaha yang valid").nullable().optional(),
    ),
    address: z.preprocess(
      (value) =>
        typeof value === "string" && value.trim() === "" ? undefined : value,
      z.string().trim().max(160, "Alamat maksimal 160 karakter").optional(),
    ),
    note: z
      .string()
      .trim()
      .max(300, "Catatan maksimal 300 karakter")
      .optional()
      .transform((value) => (value ? value : undefined)),
  })
  .superRefine((value, ctx) => {
    if (value.decision !== "REJECTED") return;
    if ((value.note?.trim().length ?? 0) < 3) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Tulis alasan penolakan minimal 3 karakter",
      });
    }
  });

const outletRequestNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
);

const outletQty = z
  .number()
  .int("Jumlah harus pas dalam satuan hitung")
  .max(1_000_000_000, "Jumlah terlalu besar");

/** Barang untuk besok; kedua daftar kosong berarti tidak butuh barang. */
export const outletRequestInputSchema = z.object({
  products: z
    .array(
      z.object({
        productId: z.uuid("Produk tidak valid"),
        requestedQty: outletQty
          .min(1, "Jumlah minimal 1")
          .max(100_000, "Jumlah terlalu banyak"),
      }),
    )
    .max(100, "Maksimal 100 produk"),
  materials: z
    .array(
      z.object({
        rawMaterialId: z.uuid("Barang tidak valid"),
        requestedQty: outletQty.min(1, "Jumlah minimal 1"),
      }),
    )
    .max(100, "Maksimal 100 barang"),
  note: outletRequestNote,
});

/** Hasil cek staff atas barang pendukung yang sampai; 0 berarti tidak ada. */
export const outletDeliveryReceiveSchema = z.object({
  requestId: z.uuid("Kiriman tidak valid"),
  note: outletRequestNote,
  items: z
    .array(
      z.object({
        itemId: z.uuid("Barang tidak valid"),
        receivedQty: outletQty.min(0, "Jumlah tidak boleh negatif"),
      }),
    )
    .min(1)
    .max(100),
});

const handoverItems = z
  .array(
    z.object({
      productId: z.uuid("Produk tidak valid"),
      qty: z
        .number()
        .int("Jumlah harus bilangan bulat")
        .min(1, "Jumlah minimal 1")
        .max(100_000, "Jumlah terlalu banyak"),
    }),
  )
  .min(1, "Tambahkan minimal satu produk")
  .max(100, "Maksimal 100 produk");

export const openShiftSchema = z
  .object({
    /** Wajib hanya bila paket alokasi belum terkunci ke satu cabang. */
    branchId: z.uuid("Pilih cabang yang valid").optional(),
    /** Paket yang jumlahnya sudah disetujui. */
    allocationId: z.uuid("Paket alokasi tidak valid").optional(),
    /** Catatan serah terima staff yang belum sempat disetujui dapur. */
    handoverId: z.uuid("Serah terima tidak valid").optional(),
    /** Laporan fisik yang diterima staff bila berbeda dari angka admin. */
    discrepancies: z
      .array(
        z.object({
          productId: z.uuid("Produk tidak valid"),
          reportedQty: z
            .number()
            .int("Jumlah fisik harus bilangan bulat")
            .min(0, "Jumlah fisik tidak boleh negatif")
            .max(100_000),
          note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
        }),
      )
      .max(100, "Maksimal 100 produk")
      .optional(),
    /** Barang pendukung dari gudang yang dicek staff saat buka shift. */
    deliveries: z.array(outletDeliveryReceiveSchema).max(20).optional(),
  })
  .refine(
    (value) => Boolean(value.allocationId) !== Boolean(value.handoverId),
    {
      message:
        "Catat dulu barang yang dibawa dari dapur. Muat ulang halaman bila tampilannya masih lama.",
      path: ["allocationId"],
    },
  );

const handoverNote = z
  .string()
  .trim()
  .max(300, "Catatan maksimal 300 karakter")
  .optional()
  .transform((value) => (value ? value : undefined));

const handoverVersion = z.number().int().min(1);

/** Catat barang yang dibawa dari dapur ke cabang. */
export const handoverCreateSchema = z.object({
  branchId: z.uuid("Pilih cabang yang valid"),
  /** Diisi dapur; staff yang menulis selalu menjadi penerimanya sendiri. */
  recipientId: z.uuid("Pilih penerima yang valid").optional(),
  items: handoverItems,
  note: handoverNote,
  /** Catatan lama yang diganti; tanpa ini catatan aktif lain ditolak. */
  replaceIds: z.array(z.uuid("Serah terima tidak valid")).max(10).optional(),
  /** Alasan bila cabangnya beda dari jadwal; tidak wajib. */
  moveReason: z.enum(MOVE_REASONS).optional(),
});

/** Perbaiki jumlah sebelum disetujui; pihak lain harus menyetujui ulang. */
export const handoverReviseSchema = z.object({
  version: handoverVersion,
  branchId: z.uuid("Pilih cabang yang valid"),
  items: handoverItems,
  note: handoverNote,
  moveReason: z.enum(MOVE_REASONS).optional(),
});

/** Versi yang dilihat di layar, agar angka yang baru diubah tidak ikut disetujui. */
export const handoverConfirmSchema = z.object({ version: handoverVersion });

export const handoverDisputeSchema = z.object({
  note: z
    .string()
    .trim()
    .min(5, "Tulis barang apa yang beda dan berapa jumlahnya")
    .max(300, "Catatan maksimal 300 karakter"),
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
  receiptPhotoKey: optionalProofKey(
    "expenses",
    "Foto struk pengeluaran tidak valid.",
  ),
  /** Staff sudah memastikan nominal yang melebihi uang tunai di laci. */
  confirmOverCash: z.boolean().optional(),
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
  /** Wajib unggah foto struk untuk kategori ini (H02). */
  requireReceiptPhoto: z.boolean().optional(),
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
        /** Barang rusak/waste; opsional agar payload lama tetap valid (H05). */
        wasteQty: z
          .number()
          .int("Waste harus bilangan bulat")
          .min(0, "Waste tidak boleh negatif")
          .max(100_000)
          .default(0),
      }),
    )
    .max(100)
    .optional(),
  /** Penutup shift memastikan barang fisik memang lebih dari catatan. */
  stockExcessConfirmed: z.boolean().optional(),
  notes: z.string().trim().max(500, "Catatan maksimal 500 karakter").optional(),
  /** Barang untuk besok; form staff selalu mengisinya. */
  outletRequest: outletRequestInputSchema.optional(),
  /** Isi shift yang dilihat penutup (`shiftActivityKey`); kosong = tidak dicek. */
  activityKey: z.string().max(200).optional(),
});

const reversalReason = z
  .string()
  .trim()
  .min(10, "Alasan minimal 10 karakter")
  .max(300, "Alasan maksimal 300 karakter");

/** Catatan restock opsional; string kosong dianggap tidak dikirim. */
const optionalRestockNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
);

/** Staff meminta restock produk/barang pendukung selama shift berjalan (H05). */
export const restockRequestCreateSchema = z
  .object({
    items: z
      .array(
        z.object({
          productId: z.uuid("Produk tidak valid"),
          requestedQty: z
            .number()
            .int("Jumlah harus bilangan bulat")
            .min(1, "Jumlah minimal 1")
            .max(100_000, "Jumlah terlalu banyak"),
        }),
      )
      .max(100, "Maksimal 100 produk per request")
      .default([]),
    materials: z
      .array(
        z.object({
          rawMaterialId: z.uuid("Barang tidak valid"),
          requestedQty: z
            .number()
            .int("Jumlah harus bilangan bulat")
            .min(1, "Jumlah minimal 1")
            .max(100_000, "Jumlah terlalu banyak"),
        }),
      )
      .max(100, "Maksimal 100 barang per request")
      .default([]),
    note: optionalRestockNote,
  })
  .refine((value) => value.items.length + value.materials.length > 0, {
    message: "Pilih minimal satu produk atau barang pendukung",
    path: ["items"],
  });

/** Admin mengirim alokasi restock ke shift yang sedang OPEN (H05). */
export const restockSendSchema = z
  .object({
    items: z
      .array(
        z.object({
          productId: z.uuid("Produk tidak valid"),
          allocatedQty: z
            .number()
            .int("Jumlah harus bilangan bulat")
            .min(1, "Jumlah minimal 1")
            .max(100_000, "Jumlah terlalu banyak"),
        }),
      )
      .max(100, "Maksimal 100 produk per kiriman")
      .default([]),
    materials: z
      .array(
        z.object({
          rawMaterialId: z.uuid("Barang tidak valid"),
          allocatedQty: z
            .number()
            .int("Jumlah harus bilangan bulat")
            .min(1, "Jumlah minimal 1")
            .max(100_000, "Jumlah terlalu banyak"),
        }),
      )
      .max(100, "Maksimal 100 barang per kiriman")
      .default([]),
    note: optionalRestockNote,
    /** Bila kiriman ini menjawab request staff, sertakan id request-nya. */
    requestId: z.uuid("Request restock tidak valid").optional(),
  })
  .refine((value) => value.items.length + value.materials.length > 0, {
    message: "Tambahkan minimal satu produk atau barang pendukung",
    path: ["items"],
  });

/** Admin menolak request restock; alasan wajib dan tercatat di audit. */
export const restockRejectSchema = z.object({ reason: reversalReason });

/** Staff mengonfirmasi terima restock dan boleh melaporkan selisih fisik. */
export const restockConfirmSchema = z.object({
  discrepancies: z
    .array(
      z.object({
        productId: z.uuid("Produk tidak valid"),
        reportedQty: z
          .number()
          .int("Jumlah fisik harus bilangan bulat")
          .min(0, "Jumlah fisik tidak boleh negatif")
          .max(100_000),
        note: z
          .string()
          .trim()
          .max(200, "Catatan maksimal 200 karakter")
          .optional(),
      }),
    )
    .max(100, "Maksimal 100 produk")
    .optional(),
  materialDiscrepancies: z
    .array(
      z.object({
        rawMaterialId: z.uuid("Barang tidak valid"),
        reportedQty: z
          .number()
          .int("Jumlah fisik harus bilangan bulat")
          .min(0, "Jumlah fisik tidak boleh negatif")
          .max(100_000),
        note: z
          .string()
          .trim()
          .max(200, "Catatan maksimal 200 karakter")
          .optional(),
      }),
    )
    .max(100, "Maksimal 100 barang")
    .optional(),
});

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

/** Tanggal alokasi opsional; kosong berarti "hari ini" (dihitung service). */
const optionalDateKey = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  dateKey.optional(),
);

/** UUID opsional yang boleh dikosongkan (null) untuk Pintu 2. */
const optionalUuidOrNull = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? null : value,
  z.uuid("Pilih data yang valid").nullable().optional(),
);

/** Catatan teks opsional; string kosong dianggap null. */
const optionalAllocationNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? null : value,
  z
    .string()
    .trim()
    .max(300, "Catatan maksimal 300 karakter")
    .nullable()
    .optional(),
);

export const stockAllocationItemSchema = z.object({
  productId: z.uuid("Produk tidak valid"),
  allocatedQty: z
    .number()
    .int("Jumlah harus bilangan bulat")
    .min(1, "Jumlah minimal 1")
    .max(100_000, "Jumlah terlalu banyak"),
});

/** Admin membuat paket alokasi stok harian (Pintu 1 atau Pintu 2). */
export const stockAllocationCreateSchema = z
  .object({
    allocationDate: optionalDateKey,
    branchId: optionalUuidOrNull,
    staffId: optionalUuidOrNull,
    note: optionalAllocationNote,
    items: z
      .array(stockAllocationItemSchema)
      .min(1, "Tambahkan minimal satu produk")
      .max(100, "Maksimal 100 produk per alokasi"),
  })
  .refine((value) => Boolean(value.branchId || value.staffId), {
    message: "Isi minimal cabang atau staff",
    path: ["branchId"],
  });

/** Override alokasi selama masih PENDING; field yang tidak dikirim tidak diubah. */
export const stockAllocationOverrideSchema = z
  .object({
    branchId: optionalUuidOrNull,
    staffId: optionalUuidOrNull,
    note: optionalAllocationNote,
    items: z
      .array(stockAllocationItemSchema)
      .min(1, "Tambahkan minimal satu produk")
      .max(100, "Maksimal 100 produk per alokasi")
      .optional(),
  })
  .refine(
    (value) =>
      value.branchId !== undefined ||
      value.staffId !== undefined ||
      value.note !== undefined ||
      value.items !== undefined,
    { message: "Tidak ada perubahan yang dikirim", path: ["branchId"] },
  );

export const stockAllocationCancelSchema = z.object({ reason: reversalReason });

export const stockAllocationCorrectItemSchema = z.object({
  productId: z.uuid("Produk tidak valid"),
  qty: z
    .number()
    .int("Jumlah harus bilangan bulat")
    .min(0, "Jumlah minimal 0")
    .max(100_000, "Jumlah terlalu banyak"),
});

/** Admin mengoreksi jumlah alokasi yang sudah diterima/diputuskan. */
export const stockAllocationCorrectSchema = z.object({
  reason: reversalReason,
  items: z
    .array(stockAllocationCorrectItemSchema)
    .min(1, "Minimal satu produk harus dikirim")
    .max(100, "Maksimal 100 produk per alokasi"),
});

/** Keputusan admin atas laporan selisih terima stok. */
export const stockAllocationResolveSchema = z.object({
  decision: z.enum(["APPROVE_STAFF", "KEEP_ADMIN"], "Keputusan tidak valid"),
  note: z
    .string()
    .trim()
    .max(300, "Catatan maksimal 300 karakter")
    .optional()
    .transform((value) => (value ? value : undefined)),
});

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
  /** `null` / kosong berarti catatan Pusat / lintas unit usaha. */
  businessUnitId: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.uuid("Pilih unit usaha yang valid").nullable().optional(),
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
}).refine((entry) => isFinanceCategory(entry.type, entry.category), {
  path: ["category"],
  message:
    "Pilih kategori dari daftar. Uang harian dicatat di shift, bahan di Belanja barang.",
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
export const forceCloseShiftSchema = closeShiftSchema.omit({
  outletRequest: true,
  activityKey: true,
}).extend({
  reason: reversalReason,
});

/** Admin mengisi uang dan barang shift yang ditutup otomatis. */
export const completeShiftSchema = closeShiftSchema.omit({
  outletRequest: true,
  activityKey: true,
});

/**
 * Tanggal uang setoran fisik diterima admin (H07). Menerima `YYYY-MM-DD`
 * (dibaca sebagai tengah malam WIB agar tidak bergeser hari), ISO string, atau
 * Date; kosong berarti `now`. Hasil selalu `Date` UTC yang aman disimpan.
 */
const settlementReceivedDate = z
  .union([z.string(), z.date()])
  .nullish()
  .transform((value, ctx) => {
    if (value === undefined || value === null) return new Date();
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) {
        ctx.addIssue({
          code: "custom",
          message: "Tanggal uang diterima tidak valid",
        });
        return z.NEVER;
      }
      return value;
    }

    const raw = value.trim();
    if (!raw) return new Date();

    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
      const parsed = new Date(`${raw}T00:00:00+07:00`);
      if (Number.isNaN(parsed.getTime()) || jakartaDateKey(parsed) !== raw) {
        ctx.addIssue({
          code: "custom",
          message: "Tanggal uang diterima tidak valid",
        });
        return z.NEVER;
      }
      return parsed;
    }

    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) {
      ctx.addIssue({
        code: "custom",
        message: "Tanggal uang diterima tidak valid",
      });
      return z.NEVER;
    }
    return parsed;
  });

/** Verifikasi setoran kas aktual & serah-terima shift oleh admin (L13, AUDIT F04). */
export const settlementReviewSchema = z.object({
  actualSettlement: z
    .number()
    .int("Nominal setoran harus bilangan bulat")
    .min(0, "Nominal setoran tidak boleh negatif")
    .max(500_000_000),
  note: z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
  receivedDate: settlementReceivedDate,
  /**
   * Kembalikan sisa layak jual (`shift_stock.physicalStock`) ke stok dapur
   * sebagai batch retur FIFO. Default aktif; admin bisa memilih tidak.
   */
  returnToKitchen: z.boolean().optional().default(true),
});

export const paymentMethodCodeSchema = z
  .string()
  .trim()
  .min(2, "Kode minimal 2 karakter")
  .max(32, "Kode maksimal 32 karakter")
  .transform((value) => value.toUpperCase().replace(/[\s-]+/g, "_"))
  .refine(
    (value) => /^[A-Z0-9_]+$/.test(value),
    "Kode hanya boleh huruf, angka, dan garis bawah (_)",
  );

const optionalAccountInfo = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? null : value,
  z
    .string()
    .trim()
    .max(300, "Info rekening / instruksi maksimal 300 karakter")
    .nullable()
    .optional(),
);

export const paymentMethodCreateSchema = z.object({
  code: paymentMethodCodeSchema,
  name: z
    .string()
    .trim()
    .min(2, "Nama metode minimal 2 karakter")
    .max(60, "Nama metode maksimal 60 karakter"),
  kind: z.enum(["CASH", "NON_CASH"], "Pilih tipe Tunai atau Non-tunai"),
  requireProofPhoto: z.boolean().default(false),
  requireReference: z.boolean().default(false),
  accountInfo: optionalAccountInfo,
  feePercentBps: z
    .number()
    .int("Biaya admin harus bilangan bulat (basis points)")
    .min(0, "Biaya admin minimal 0%")
    .max(10_000, "Biaya admin maksimal 100%")
    .default(0),
  sortOrder: z
    .number()
    .int("Urutan tampil harus bilangan bulat")
    .min(0, "Urutan tampil minimal 0")
    .max(9_999, "Urutan tampil maksimal 9999")
    .default(0),
  isActive: z.boolean().default(true),
});

export const paymentMethodUpdateSchema = z.object({
  code: paymentMethodCodeSchema.optional(),
  name: z
    .string()
    .trim()
    .min(2, "Nama metode minimal 2 karakter")
    .max(60, "Nama metode maksimal 60 karakter")
    .optional(),
  kind: z
    .enum(["CASH", "NON_CASH"], "Pilih tipe Tunai atau Non-tunai")
    .optional(),
  requireProofPhoto: z.boolean().optional(),
  requireReference: z.boolean().optional(),
  accountInfo: optionalAccountInfo,
  feePercentBps: z
    .number()
    .int("Biaya admin harus bilangan bulat (basis points)")
    .min(0, "Biaya admin minimal 0%")
    .max(10_000, "Biaya admin maksimal 100%")
    .optional(),
  sortOrder: z
    .number()
    .int("Urutan tampil harus bilangan bulat")
    .min(0, "Urutan tampil minimal 0")
    .max(9_999, "Urutan tampil maksimal 9999")
    .optional(),
  isActive: z.boolean().optional(),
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
  paymentMethodId: z.uuid("Metode pembayaran tidak valid").optional(),
  cashReceived: z
    .number()
    .int("Nominal harus bilangan bulat")
    .min(0, "Nominal tidak boleh negatif")
    .max(500_000_000),
  /**
   * Bagian tunai pada bayar campur (tunai + satu metode non-tunai). Sisanya
   * otomatis non-tunai; batas terhadap total dicek service.
   */
  splitCashAmount: z
    .number()
    .int("Nominal harus bilangan bulat")
    .min(0, "Nominal tidak boleh negatif")
    .max(500_000_000)
    .default(0),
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
  /** Foto bukti QRIS privat; wajib untuk pembayaran QRIS (dicek service). */
  qrisPhotoKey: optionalProofKey("qris", "Foto bukti QRIS tidak valid."),
  note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  idempotencyKey: optionalIdempotencyKey,
});

/**
 * Koreksi metode bayar mandiri oleh staff pemilik shift (H06). Arah
 * ditentukan oleh `targetMethod`: ke tunai wajib nominal uang diterima, ke
 * campur (`SPLIT`) wajib bagian tunainya. Dari tunai ke QRIS/campur wajib
 * referensi + foto bukti; itu dicek service karena bergantung metode asal.
 */
export const changeSalePaymentMethodSchema = z
  .object({
    targetMethod: z.enum(
      ["CASH", "QRIS", "SPLIT"],
      "Metode pembayaran tidak valid",
    ),
    /** Metode non-tunai tujuan; kosong = tetap memakai metode sekarang/QRIS. */
    paymentMethodId: z.uuid("Metode pembayaran tidak valid").optional(),
    splitCashAmount: z
      .number()
      .int("Nominal harus bilangan bulat")
      .min(1, "Isi bagian yang dibayar tunai.")
      .max(500_000_000)
      .optional(),
    reason: z
      .string()
      .trim()
      .min(5, "Alasan minimal 5 karakter")
      .max(300, "Alasan maksimal 300 karakter"),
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
    qrisPhotoKey: optionalProofKey("qris", "Foto bukti QRIS tidak valid."),
    cashReceived: z
      .number()
      .int("Nominal harus bilangan bulat")
      .min(0, "Nominal tidak boleh negatif")
      .max(500_000_000)
      .optional(),
  })
  .superRefine((value, ctx) => {
    if (
      value.targetMethod === "SPLIT" &&
      value.splitCashAmount === undefined
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["splitCashAmount"],
        message: "Isi bagian yang dibayar tunai.",
      });
    }
    if (value.targetMethod === "CASH" && value.cashReceived === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["cashReceived"],
        message: "Uang tunai yang diterima wajib diisi.",
      });
    }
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

/** Keputusan massal atas transaksi QRIS PENDING. */
export const bulkQrisReviewSchema = z
  .object({
    ids: z
      .array(z.uuid("ID transaksi tidak valid"))
      .min(1, "Pilih minimal 1 transaksi")
      .max(100, "Maksimal 100 item sekaligus"),
    decision: z.enum(["VERIFIED", "DISPUTED"]),
    note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  })
  .refine((value) => value.decision === "VERIFIED" || Boolean(value.note), {
    message: "Tulis alasan selisih / dana tidak masuk",
    path: ["note"],
  });

/** Keputusan massal atas pengeluaran PENDING. */
export const bulkExpenseReviewSchema = z
  .object({
    ids: z
      .array(z.uuid("ID pengeluaran tidak valid"))
      .min(1, "Pilih minimal 1 pengeluaran")
      .max(100, "Maksimal 100 item sekaligus"),
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  })
  .refine((value) => value.decision === "APPROVED" || Boolean(value.note), {
    message: "Tulis alasan penolakan",
    path: ["note"],
  });

/** Verifikasi massal setoran kas aktual untuk beberapa shift sekaligus. */
export const bulkSettlementReviewSchema = z.object({
  items: z
    .array(
      z.object({
        shiftId: z.uuid("ID shift tidak valid"),
        actualSettlement: z
          .number()
          .int("Nominal setoran harus bilangan bulat")
          .min(0, "Nominal setoran tidak boleh negatif")
          .max(500_000_000),
      }),
    )
    .min(1, "Pilih minimal 1 shift")
    .max(100, "Maksimal 100 item sekaligus"),
  receivedDate: settlementReceivedDate,
  note: z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
});

/** Keputusan massal atas pengajuan master. */
export const bulkMasterRequestReviewSchema = z
  .object({
    ids: z
      .array(z.uuid("ID pengajuan tidak valid"))
      .min(1, "Pilih minimal 1 pengajuan")
      .max(100, "Maksimal 100 item sekaligus"),
    decision: z.enum(["APPROVED", "REJECTED"]),
    note: z.string().trim().max(200, "Catatan maksimal 200 karakter").optional(),
  })
  .refine(
    (value) =>
      value.decision === "APPROVED" ||
      (value.note !== undefined && value.note.length >= 3),
    {
      message: "Tulis alasan penolakan minimal 3 karakter",
      path: ["note"],
    },
  );

// ---------------------------------------------------------------------------
// Inventori dapur (Fase 2)
// ---------------------------------------------------------------------------

/** Boleh kosong: petugas bisa melengkapi satuan setelah barang didaftarkan. */
const rawMaterialUnit = z
  .string()
  .trim()
  .max(20, "Satuan maksimal 20 karakter")
  .default("");

/** Satuan disimpan huruf kecil agar "Kg" dan "kg" tidak tercampur. */
export const materialUnitSchema = z.object({
  name: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, "Nama satuan wajib diisi")
    .max(20, "Nama satuan maksimal 20 karakter"),
});

export const materialUnitUpdateSchema = z.object({ isActive: z.boolean() });

export const rawMaterialSchema = z.object({
  name: z.string().trim().min(2, "Nama bahan minimal 2 karakter").max(80),
  category: z
    .enum(RAW_MATERIAL_CATEGORIES, "Pilih kategori barang yang valid")
    .default("MAIN"),
  usedIn: z
    .enum(RAW_MATERIAL_USED_IN, "Pilih bagian pemakai yang valid")
    .default("KITCHEN"),
  /** `null` / kosong berarti bahan bersama lintas unit usaha. */
  businessUnitId: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.uuid("Pilih unit usaha yang valid").nullable().optional(),
  ),
  purchaseUnit: rawMaterialUnit,
  usageUnit: rawMaterialUnit,
  /** `null` berarti isi per satuan beli belum diketahui. */
  conversionFactor: z
    .number()
    .int("Isi harus bilangan bulat")
    .min(1, "Isi minimal 1")
    .max(1_000_000, "Isi terlalu besar")
    .nullable()
    .default(null),
});

export const rawMaterialUpdateSchema = rawMaterialSchema.extend({
  /** Tidak dikirim berarti nilai lama dipertahankan. */
  usedIn: z
    .enum(RAW_MATERIAL_USED_IN, "Pilih bagian pemakai yang valid")
    .optional(),
  isActive: z.boolean(),
});

/** Penyesuaian stok manual / stock opname; alasan wajib minimal 5 karakter. */
/** Pengaturan stok barang, terpisah dari data barangnya. */
export const rawMaterialStockSettingsSchema = z.object({
  minStockQty: z
    .number()
    .int("Stok minimum harus bilangan bulat")
    .min(0, "Stok minimum tidak boleh negatif")
    .max(1_000_000_000, "Stok minimum terlalu besar"),
  /** Biaya rata-rata per satuan pakai dalam sen rupiah. */
  avgUnitCostCents: z
    .number()
    .int("Biaya satuan harus bilangan bulat (sen rupiah)")
    .min(0, "Biaya satuan tidak boleh negatif")
    .max(1_000_000_000, "Biaya satuan terlalu besar"),
});

export const rawMaterialAdjustSchema = z.object({
  location: z
    .enum(STOCK_LOCATIONS, "Pilih tempat stok yang valid")
    .default("WAREHOUSE"),
  newStockQty: z
    .number()
    .int("Stok fisik harus bilangan bulat")
    .min(0, "Stok fisik tidak boleh negatif")
    .max(1_000_000_000, "Stok fisik terlalu besar"),
  reason: z
    .string()
    .trim()
    .min(5, "Alasan minimal 5 karakter")
    .max(300, "Alasan maksimal 300 karakter"),
});

const kitchenRequestNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
);

/** Permintaan barang dapur ke gudang; jumlah dalam satuan pakai. */
export const kitchenRequestCreateSchema = z.object({
  note: kitchenRequestNote,
  items: z
    .array(
      z.object({
        rawMaterialId: z.uuid("Barang tidak valid"),
        requestedQty: z
          .number()
          .int("Jumlah harus pas dalam satuan hitung")
          .min(1, "Jumlah minimal 1")
          .max(1_000_000_000, "Jumlah terlalu besar"),
      }),
    )
    .min(1, "Pilih minimal satu barang")
    .max(50, "Maksimal 50 barang per permintaan"),
});

/** Admin mengirim barang; jumlah boleh dikurangi, 0 berarti tidak dikirim. */
export const kitchenRequestSendSchema = z.object({
  note: kitchenRequestNote,
  items: z
    .array(
      z.object({
        rawMaterialId: z.uuid("Barang tidak valid"),
        sentQty: z
          .number()
          .int("Jumlah harus pas dalam satuan hitung")
          .min(0, "Jumlah tidak boleh negatif")
          .max(1_000_000_000, "Jumlah terlalu besar"),
      }),
    )
    .min(1, "Pilih minimal satu barang")
    .max(50, "Maksimal 50 barang per permintaan"),
});

export const kitchenRequestReasonSchema = z.object({ reason: reversalReason });

/** Permintaan yang dibuat admin untuk satu cabang. */
export const outletRequestCreateSchema = outletRequestInputSchema.extend({
  branchId: z.uuid("Pilih cabang yang valid"),
});

/** Admin mengirim barang; 0 berarti tidak dikirim. */
export const outletRequestSendSchema = z.object({
  allocationDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid"),
  note: outletRequestNote,
  items: z
    .array(
      z.object({
        itemId: z.uuid("Barang tidak valid"),
        sentQty: outletQty.min(0, "Jumlah tidak boleh negatif"),
      }),
    )
    .min(1, "Pilih minimal satu barang")
    .max(200, "Barang terlalu banyak"),
});

/** Keputusan admin atas selisih barang yang diterima gerobak. */
export const outletRequestResolveSchema = z.object({
  decision: z.enum(["FOLLOW_STAFF", "KEEP_SENT"], "Pilih keputusan"),
  note: outletRequestNote,
});

/** Supplier nota belanja opsional; string kosong dianggap tidak diisi. */
const optionalPurchaseSupplier = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(120, "Supplier maksimal 120 karakter").optional(),
);

/** Catatan nota belanja opsional; string kosong dianggap tidak diisi. */
const optionalPurchaseNote = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim() === "" ? undefined : value,
  z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
);

const rawMaterialPurchaseItemSchema = z.object({
  rawMaterialId: z.uuid("Bahan baku tidak valid"),
  purchaseQty: z
    .number()
    .positive("Jumlah beli harus lebih dari 0")
    .max(1_000_000, "Jumlah beli terlalu besar")
    .refine(
      (value) => Math.abs(value * 1000 - Math.round(value * 1000)) < 1e-6,
      "Jumlah beli maksimal 3 angka di belakang koma",
    ),
  totalCost: z
    .number()
    .int("Total harga harus bilangan bulat")
    .min(1, "Total harga minimal Rp 1")
    .max(500_000_000, "Total harga terlalu besar"),
});

/**
 * Nota belanja bahan baku multi-item. Satu bahan hanya boleh muncul sekali
 * per nota agar kalkulasi moving average dan penguncian baris stok deterministik.
 */
export const rawMaterialPurchaseSchema = z.object({
  purchaseDate: optionalDateKey,
  supplierName: optionalPurchaseSupplier,
  businessUnitId: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? null : value,
    z.uuid("Pilih unit usaha yang valid").nullable().optional(),
  ),
  paymentMethod: z.enum(["CASH", "TRANSFER", "QRIS"]).default("CASH"),
  receiptPhotoKey: optionalProofKey(
    "purchases",
    "Foto nota pembelian tidak valid.",
  ),
  note: optionalPurchaseNote,
  /** Opsi otomatis mencatat pengeluaran ke Buku Kas Umum (kategori Bahan Baku). */
  recordToFinance: z.boolean().default(true),
  items: z
    .array(rawMaterialPurchaseItemSchema)
    .min(1, "Tambahkan minimal satu bahan belanja")
    .max(50, "Maksimal 50 bahan per nota")
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, index) => {
        if (seen.has(item.rawMaterialId)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "rawMaterialId"],
            message:
              "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu nota.",
          });
        }
        seen.add(item.rawMaterialId);
      });
    }),
});

/** Alasan wajib saat nota belanja bahan dibatalkan (void). */
export const rawMaterialPurchaseVoidSchema = z.object({
  reason: reversalReason,
});

/**
 * Catat batch produksi harian. `materials` boleh kosong (hanya mencatat hasil);
 * bila diisi,
 * setiap bahan wajib unik dan minimal 1 satuan pakai.
 */
export const productionBatchCreateSchema = z.object({
  productId: z.uuid("Produk tidak valid"),
  productionDate: optionalDateKey,
  /** Jumlah layak jual (tidak termasuk reject). */
  qtyProduced: z
    .number()
    .int("Jumlah jadi harus bilangan bulat")
    .min(1, "Jumlah jadi minimal 1")
    .max(1_000_000, "Jumlah jadi terlalu besar"),
  /** Jumlah gagal/rusak di dapur; biaya bahan tetap dibebankan ke qty layak jual. */
  qtyRejected: z
    .number()
    .int("Jumlah gagal harus bilangan bulat")
    .min(0, "Jumlah gagal tidak boleh negatif")
    .max(1_000_000, "Jumlah gagal terlalu besar")
    .default(0),
  note: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
  ),
  materials: z
    .array(
      z.object({
        rawMaterialId: z.uuid("Bahan baku tidak valid"),
        qtyUsed: z
          .number()
          .int("Pemakaian bahan harus bilangan bulat")
          .min(1, "Pemakaian bahan minimal 1")
          .max(1_000_000_000, "Pemakaian bahan terlalu besar"),
      }),
    )
    .max(50, "Maksimal 50 bahan per batch")
    .superRefine((items, ctx) => {
      const seen = new Set<string>();
      items.forEach((item, index) => {
        if (seen.has(item.rawMaterialId)) {
          ctx.addIssue({
            code: "custom",
            path: [index, "rawMaterialId"],
            message:
              "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu batch.",
          });
        }
        seen.add(item.rawMaterialId);
      });
    })
    .default([]),
});

/** Alasan wajib saat batch produksi dibatalkan (void). */
const uniqueIds = (message: string) => (ids: string[], ctx: z.RefinementCtx) => {
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: "custom", message });
  }
};

/** Atur adonan: nama, bahan yang biasa dipakai, dan menu hasil pembagiannya. */
export const doughSaveSchema = z.object({
  id: z.uuid("Adonan tidak valid").optional(),
  name: z
    .string()
    .trim()
    .min(3, "Nama adonan minimal 3 karakter")
    .max(80, "Nama adonan maksimal 80 karakter"),
  notes: z.preprocess(
    (value) =>
      typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().max(300, "Catatan maksimal 300 karakter").optional(),
  ),
  isActive: z.boolean().default(true),
  materialIds: z
    .array(z.uuid("Bahan tidak valid"))
    .min(1, "Pilih minimal satu bahan")
    .max(50, "Maksimal 50 bahan per adonan")
    .superRefine(uniqueIds("Bahan yang sama tidak boleh dipilih dua kali.")),
  productIds: z
    .array(z.uuid("Menu tidak valid"))
    .min(1, "Pilih minimal satu menu")
    .max(20, "Maksimal 20 menu per adonan")
    .superRefine(uniqueIds("Menu yang sama tidak boleh dipilih dua kali.")),
});

/** Catat satu kali membuat adonan: bahan terpakai dan hasil porsi tiap menu. */
export const doughBatchCreateSchema = z.object({
  doughId: z.uuid("Pilih adonan"),
  productionDate: optionalDateKey,
  note: productionBatchCreateSchema.shape.note,
  materials: productionBatchCreateSchema.shape.materials.refine(
    (items) => items.length > 0,
    "Isi minimal satu bahan yang dipakai",
  ),
  outputs: z
    .array(
      z.object({
        productId: z.uuid("Menu tidak valid"),
        qtyProduced: productionBatchCreateSchema.shape.qtyProduced,
        qtyRejected: productionBatchCreateSchema.shape.qtyRejected,
      }),
    )
    .min(1, "Isi hasil minimal satu menu")
    .max(20, "Maksimal 20 menu per adonan")
    .superRefine((items, ctx) =>
      uniqueIds("Menu yang sama tidak boleh diisi dua kali.")(
        items.map((item) => item.productId),
        ctx as z.RefinementCtx,
      ),
    ),
});

export const productionBatchVoidSchema = z.object({
  reason: reversalReason,
});

const pushEndpoint = z
  .string()
  .max(2048)
  .refine(isAllowedPushEndpoint, "Layanan notifikasi browser tidak dikenal.");

export const pushEndpointSchema = z.object({ endpoint: pushEndpoint });

export const pushSubscriptionSchema = z.object({
  endpoint: pushEndpoint,
  keys: z.object({
    // Kunci publik P-256 (65 byte) dan rahasia 16 byte dalam base64url.
    p256dh: z.string().regex(/^[\w-]{87}$/),
    auth: z.string().regex(/^[\w-]{22}$/),
  }),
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

/** Satu orang di jadwal: akun aplikasi, atau nama yang diketik. */
export const scheduleCreateSchema = z
  .object({
    staffId: z.uuid("Pilih staff yang valid").optional(),
    personName: z
      .string()
      .trim()
      .transform((value) => value.replace(/\s+/g, " "))
      .pipe(z.string().min(2, "Nama minimal 2 huruf").max(60, "Nama maksimal 60 huruf"))
      .optional(),
    /** `null` = libur. */
    branchId: z.uuid("Pilih cabang yang valid").nullable(),
    startDate: dateKey,
    /** `null` = cabang tetap sampai diganti. */
    endDate: dateKey.nullable(),
    isTraining: z.boolean().default(false),
    note: handoverNote,
  })
  .refine((value) => Boolean(value.staffId) !== Boolean(value.personName), {
    message: "Pilih akun atau ketik namanya, salah satu saja",
    path: ["staffId"],
  })
  .refine((value) => !value.endDate || value.endDate >= value.startDate, {
    message: "Tanggal selesai tidak boleh sebelum tanggal mulai",
    path: ["endDate"],
  })
  .refine((value) => value.branchId || value.endDate, {
    message: "Libur harus punya tanggal selesai",
    path: ["endDate"],
  });

export const scheduleLinkSchema = z.object({
  personName: z.string().trim().min(1).max(60),
  staffId: z.uuid("Pilih akun yang valid"),
});

/** Jam operasional dan toleransi terlambat, diatur dari Jadwal cabang. */
export const branchHoursSchema = z.object({
  hours: branchHours.nullable(),
  lateToleranceMin: z.literal(LATE_TOLERANCE_OPTIONS, "Pilih batas toleransi"),
  /** Pakai toleransi yang sama untuk semua cabang aktif. */
  toleranceForAll: z.boolean().default(false),
});
