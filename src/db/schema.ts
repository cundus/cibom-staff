import { sql } from "drizzle-orm";
import type {
  EmergencyRelation,
  Gender,
  MaritalStatus,
} from "@/lib/employees";
import type { LocationIssue } from "@/lib/attendance";
import type { Permission } from "@/lib/permissions";
import {
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", [
  "STAFF_PENJUALAN",
  "STAFF_PRODUKSI",
  "ADMIN",
  "OWNER",
  "DEVELOPER",
]);
export const shiftStatusEnum = pgEnum("shift_status", [
  "OPEN",
  "CLOSED",
  "CANCELLED",
]);
/** Absen mulai jaga atau selesai jaga. */
export const attendanceKindEnum = pgEnum("attendance_kind", ["IN", "OUT"]);
export const paymentMethodEnum = pgEnum("payment_method", ["CASH", "QRIS"]);
/** Tipe dasar metode pembayaran master: masuk laci kas (CASH) atau non-tunai/rekonsiliasi (NON_CASH). */
export const paymentMethodKindEnum = pgEnum("payment_method_kind", [
  "CASH",
  "NON_CASH",
]);
/** Status transaksi penjualan: VOID tidak dihitung di laporan/kas (R02). */
export const transactionStatusEnum = pgEnum("transaction_status", [
  "COMPLETED",
  "VOID",
]);
/**
 * Status pengeluaran shift (AUDIT F01). PENDING dan APPROVED mengurangi kas
 * di laci; hanya APPROVED yang mengurangi kewajiban setor final.
 */
export const expenseStatusEnum = pgEnum("expense_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
]);
/**
 * Status rekonsiliasi pembayaran QRIS (L12, AUDIT F03). Transaksi baru dari
 * kasir berstatus PENDING sampai dicocokkan admin dengan mutasi merchant.
 */
export const qrisStatusEnum = pgEnum("qris_status", [
  "PENDING",
  "VERIFIED",
  "DISPUTED",
]);
/**
 * Status verifikasi setoran & serah-terima shift yang sudah ditutup (L13,
 * AUDIT F04). `PENDING` saat baru ditutup staff; `VERIFIED` setelah admin
 * menerima uang fisik & cek sisa stok.
 */
export const settlementStatusEnum = pgEnum("settlement_status", [
  "PENDING",
  "VERIFIED",
]);
/** Jenis catatan keuangan umum di luar shift. */
export const financeEntryTypeEnum = pgEnum("finance_entry_type", [
  "INCOME",
  "EXPENSE",
]);
/** Catatan keuangan mengikuti pola reversal: ACTIVE → VOID (tanpa hard-delete). */
export const financeEntryStatusEnum = pgEnum("finance_entry_status", [
  "ACTIVE",
  "VOID",
]);
export const financePaymentMethodEnum = pgEnum("finance_payment_method", [
  "CASH",
  "TRANSFER",
  "QRIS",
]);
/** Jenis alokasi stok harian: paket buka shift atau kiriman restock tengah shift (H03/H05). */
export const stockAllocationTypeEnum = pgEnum("stock_allocation_type", [
  "INITIAL",
  "RESTOCK",
]);
export const stockAllocationStatusEnum = pgEnum("stock_allocation_status", [
  "PENDING",
  "RECEIVED",
  "DISCREPANCY",
  "RESOLVED",
  "CANCELLED",
]);
/** Status permintaan restock tengah shift dari staff (H05). */
export const restockRequestStatusEnum = pgEnum("restock_request_status", [
  "PENDING",
  "FULFILLED",
  "REJECTED",
  "CANCELLED",
]);
/** Jenis data master yang diajukan staff untuk disetujui Admin/Owner (H08). */
export const masterRequestTypeEnum = pgEnum("master_request_type", [
  "PRODUCT",
  "BRANCH",
]);
export const masterRequestStatusEnum = pgEnum("master_request_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);
/** Kategori bahan baku dapur (Fase 2). */
export const rawMaterialCategoryEnum = pgEnum("raw_material_category", [
  "MAIN",
  "CONSUMABLE",
  "PACKAGING",
  "SEASONING",
  "OIL",
]);
/** Bagian yang boleh mengambil barang: dapur, outlet/gerobak, atau keduanya. */
export const rawMaterialUsedInEnum = pgEnum("raw_material_used_in", [
  "KITCHEN",
  "OUTLET",
  "BOTH",
]);
/** Jenis mutasi stok bahan baku: belanja, pemakaian produksi, dan koreksi manual. */
export const rawMaterialMovementTypeEnum = pgEnum("raw_material_movement_type", [
  "PURCHASE",
  "PURCHASE_VOID",
  "PRODUCTION_USE",
  "PRODUCTION_VOID",
  "ADJUSTMENT",
  "TRANSFER",
  "TRANSFER_VOID",
  "OUTLET_SEND",
  "OUTLET_VOID",
]);
/** Tempat stok barang disimpan. Semua mutasi memakai gudang; `KITCHEN` tidak dipakai lagi. */
export const stockLocationEnum = pgEnum("stock_location", [
  "WAREHOUSE",
  "KITCHEN",
]);
/**
 * Barang gudang yang dipakai dapur. Hanya `SENT` (tercatat) dan `VOID` (batal,
 * stok dikembalikan) yang masih dipakai.
 */
export const kitchenRequestStatusEnum = pgEnum("kitchen_request_status", [
  "PENDING",
  "SENT",
  "REJECTED",
  "CANCELLED",
  "VOID",
]);
/**
 * Permintaan barang cabang untuk hari berikutnya. `NOT_NEEDED` mencatat jawaban
 * "tidak butuh barang", `DISCREPANCY` menunggu keputusan admin atas selisih terima.
 */
export const outletRequestStatusEnum = pgEnum("outlet_request_status", [
  "NOT_NEEDED",
  "PENDING",
  "SENT",
  "DISCREPANCY",
  "RECEIVED",
  "REJECTED",
  "CANCELLED",
  "VOID",
]);
/**
 * Serah terima dagangan di dapur. `PENDING` menunggu pihak lain menekan
 * "Jumlah sesuai"; stok dapur baru berkurang setelah itu, atau saat shift
 * terpaksa dibuka lebih dulu.
 */
export const stockHandoverStatusEnum = pgEnum("stock_handover_status", [
  "PENDING",
  "CONFIRMED",
  "CANCELLED",
]);
/** Nota belanja bahan mengikuti pola reversal: ACTIVE → VOID (tanpa hard-delete). */
export const purchaseStatusEnum = pgEnum("purchase_status", ["ACTIVE", "VOID"]);
/** Batch produksi mengikuti pola reversal: ACTIVE → VOID (tanpa hard-delete). */
export const productionBatchStatusEnum = pgEnum("production_batch_status", [
  "ACTIVE",
  "VOID",
]);
/** Status pendaftaran karyawan publik sebelum diverifikasi Admin/Owner. */
export const staffRegistrationStatusEnum = pgEnum("staff_registration_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
]);

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    username: text("username").notNull(),
    email: text("email"),
    phone: text("phone"),
    passwordHash: text("password_hash").notNull(),
    role: userRoleEnum("role").notNull().default("STAFF_PENJUALAN"),
    isActive: boolean("is_active").notNull().default(true),
    /** Wajib ganti password saat login pertama / setelah reset Admin. */
    mustChangePassword: boolean("must_change_password")
      .notNull()
      .default(false),
    /** Dinaikkan untuk membatalkan semua sesi (JWT) milik user ini. */
    sessionVersion: integer("session_version").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("users_username_unique").on(sql`lower(${table.username})`),
    uniqueIndex("users_email_unique")
      .on(sql`lower(${table.email})`)
      .where(sql`${table.email} is not null`),
    uniqueIndex("users_phone_unique")
      .on(table.phone)
      .where(sql`${table.phone} is not null`),
  ],
);

/**
 * Pendaftaran karyawan dari form publik. Baris `PENDING` menjadi akun staff
 * setelah diverifikasi Admin/Owner; email & nomor HP dijaga unik selama masih
 * menunggu agar antrian tidak berisi duplikat.
 */
export const staffRegistrations = pgTable(
  "staff_registrations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull(),
    status: staffRegistrationStatusEnum("status").notNull().default("PENDING"),
    assignedRole: userRoleEnum("assigned_role"),
    createdUserId: uuid("created_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    rejectionReason: text("rejection_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("staff_registrations_pending_email_unique")
      .on(sql`lower(${table.email})`)
      .where(sql`${table.status} = 'PENDING'`),
    uniqueIndex("staff_registrations_pending_phone_unique")
      .on(table.phone)
      .where(sql`${table.status} = 'PENDING'`),
    index("staff_registrations_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

/**
 * HP atau browser yang mengaktifkan notifikasi. `sessionVersion` disalin dari
 * user supaya reset password atau "keluarkan dari semua perangkat" otomatis
 * menghentikan notifikasi di perangkat lama.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Alamat kirim rahasia dari layanan push browser; satu per perangkat. */
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    sessionVersion: integer("session_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
    index("push_subscriptions_user_idx").on(table.userId),
  ],
);

/**
 * Data pribadi karyawan dari form `/data-karyawan`. Hanya owner yang boleh
 * membacanya. `userId` terisi bila orangnya sudah punya akun aplikasi.
 */
export const employees = pgTable(
  "employees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fullName: text("full_name").notNull(),
    nik: text("nik").notNull(),
    address: text("address").notNull(),
    birthDate: date("birth_date").notNull(),
    gender: text("gender").$type<Gender>().notNull(),
    maritalStatus: text("marital_status").$type<MaritalStatus>().notNull(),
    joinedOn: date("joined_on").notNull(),
    phone: text("phone").notNull(),
    email: text("email").notNull(),
    emergencyName: text("emergency_name").notNull(),
    emergencyRelation: text("emergency_relation")
      .$type<EmergencyRelation>()
      .notNull(),
    emergencyPhone: text("emergency_phone").notNull(),
    bankName: text("bank_name").notNull(),
    bankAccountNumber: text("bank_account_number").notNull(),
    photoKey: text("photo_key").notNull(),
    /** Jawaban pengisi: sudah terdaftar di aplikasi atau belum. */
    hasAccount: boolean("has_account").notNull(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("employees_nik_unique").on(table.nik),
    uniqueIndex("employees_user_unique").on(table.userId),
  ],
);

/**
 * Override permission per role. Bila sebuah role belum punya baris di sini,
 * `ROLE_PERMISSIONS` bawaan dari kode dipakai. Hanya OWNER/DEVELOPER yang boleh
 * mengubahnya lewat `/admin/role`.
 */
export const rolePermissions = pgTable("role_permissions", {
  role: userRoleEnum("role").primaryKey(),
  permissions: jsonb("permissions").$type<Permission[]>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedById: uuid("updated_by_id").references(() => users.id, {
    onDelete: "set null",
  }),
});

/**
 * Master unit usaha (Cimol, Jasuke, dst.). Satu cabang terikat tepat ke satu
 * unit usaha, sedangkan produk boleh `null` untuk produk bersama lintas usaha.
 */
export const businessUnits = pgTable(
  "business_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Kode unik uppercase, mis. `CIMOL`, `JASUKE`. */
    code: text("code").notNull(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("business_units_code_unique").on(sql`lower(${table.code})`),
    uniqueIndex("business_units_name_unique").on(sql`lower(${table.name})`),
    index("business_units_active_sort_idx").on(
      table.isActive,
      table.sortOrder,
      table.name,
    ),
    check("business_units_sort_non_negative", sql`${table.sortOrder} >= 0`),
  ],
);

export const branches = pgTable(
  "branches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    address: text("address"),
    /** Setiap cabang/gerobak terikat tepat ke satu unit usaha. */
    businessUnitId: uuid("business_unit_id")
      .notNull()
      .references(() => businessUnits.id, { onDelete: "restrict" }),
    isActive: boolean("is_active").notNull().default(true),
    /** Titik cabang dari absen yang disetujui admin; `null` = belum ada. */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    /** Jam buka dan tutup `HH:MM` WIB; `null` = tidak dicek. */
    openTime: text("open_time"),
    closeTime: text("close_time"),
    /** Absen masuk baru ditandai terlambat bila lewat sekian menit dari jam buka. */
    lateToleranceMin: integer("late_tolerance_min").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("branches_name_unique").on(sql`lower(${table.name})`),
    index("branches_business_unit_idx").on(table.businessUnitId),
    check(
      "branches_point_complete",
      sql`(${table.latitude} is null) = (${table.longitude} is null)`,
    ),
    check(
      "branches_hours_complete",
      sql`(${table.openTime} is null) = (${table.closeTime} is null)`,
    ),
    check(
      "branches_late_tolerance_range",
      sql`${table.lateToleranceMin} between 0 and 120`,
    ),
  ],
);

/**
 * Staff yang diizinkan admin bergabung ke shift berjalan di suatu cabang.
 * Tidak membatasi siapa yang boleh membuka shift; kosong berarti tidak ada
 * yang bisa bergabung.
 */
export const branchJoinStaff = pgTable(
  "branch_join_staff",
  {
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.branchId, table.staffId] }),
    index("branch_join_staff_staff_idx").on(table.staffId),
  ],
);

/**
 * Jadwal penempatan orang di cabang. `endDate` kosong berarti cabang tetap
 * sejak `startDate`; terisi berarti perubahan sementara yang menang atas cabang
 * tetap (`branchId` kosong = libur). Orangnya akun aplikasi atau nama yang
 * diketik. Jadwal hanya membantu mengisi layar, tidak pernah menahan shift.
 */
export const branchSchedules = pgTable(
  "branch_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id").references(() => branches.id, {
      onDelete: "cascade",
    }),
    staffId: uuid("staff_id").references(() => users.id, {
      onDelete: "cascade",
    }),
    /** Karyawan yang belum memakai aplikasi. */
    personName: text("person_name"),
    isTraining: boolean("is_training").notNull().default(false),
    /** `YYYY-MM-DD` (Asia/Jakarta), kedua ujungnya ikut dihitung. */
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    note: text("note"),
    /** Tercatat sendiri saat barang dicatat untuk cabang lain dari jadwal. */
    isSudden: boolean("is_sudden").notNull().default(false),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("branch_schedules_staff_idx").on(table.staffId),
    index("branch_schedules_end_date_idx").on(table.endDate),
    check(
      "branch_schedules_one_person",
      sql`num_nonnulls(${table.staffId}, ${table.personName}) = 1`,
    ),
    check(
      "branch_schedules_dates",
      sql`${table.endDate} is null or ${table.endDate} >= ${table.startDate}`,
    ),
    check(
      "branch_schedules_off_is_temporary",
      sql`${table.branchId} is not null or ${table.endDate} is not null`,
    ),
  ],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: text("category").notNull().default("Snack"),
    sellPrice: integer("sell_price").notNull(),
    /** Harga Pokok Penjualan (harga modal) per unit. */
    hpp: integer("hpp").notNull().default(0),
    /**
     * Unit usaha pemilik produk. `null` berarti produk bersama yang tampil di
     * semua unit usaha.
     */
    businessUnitId: uuid("business_unit_id").references(
      () => businessUnits.id,
      { onDelete: "restrict" },
    ),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("products_name_unique").on(sql`lower(${table.name})`),
    index("products_category_idx").on(table.category),
    index("products_business_unit_idx").on(table.businessUnitId),
    check("products_sell_price_non_negative", sql`${table.sellPrice} >= 0`),
    check("products_hpp_non_negative", sql`${table.hpp} >= 0`),
  ],
);

/**
 * Master bahan baku dapur (Fase 2). Stok & biaya disimpan dalam satuan pakai
 * (`gram`, `ml`, `pcs`) agar pemakaian resep presisi; `purchaseUnit` +
 * `conversionFactor` dipakai untuk menampilkan estimasi satuan beli.
 * `businessUnitId` null berarti bahan bersama lintas unit usaha.
 */
/**
 * Pilihan satuan barang (kg, gram, bungkus, ...). Barang menyimpan nama
 * satuannya, jadi satuan hanya bisa ditambah atau dinonaktifkan, tidak diubah.
 */
export const materialUnits = pgTable(
  "material_units",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("material_units_name_unique").on(sql`lower(${table.name})`),
  ],
);

export const rawMaterials = pgTable(
  "raw_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    category: rawMaterialCategoryEnum("category").notNull().default("MAIN"),
    usedIn: rawMaterialUsedInEnum("used_in").notNull().default("KITCHEN"),
    /**
     * `false` bila satuan atau isi per satuan beli belum diketahui. Barang
     * seperti ini belum boleh dibelanjakan, di-opname, atau dipakai resep.
     */
    isComplete: boolean("is_complete").notNull().default(true),
    businessUnitId: uuid("business_unit_id").references(
      () => businessUnits.id,
      { onDelete: "restrict" },
    ),
    /** Satuan saat membeli, mis. `kg`, `jerigen`, `pack`. */
    purchaseUnit: text("purchase_unit").notNull(),
    /** Satuan pakai di resep/produksi, mis. `gram`, `ml`, `pcs`. */
    usageUnit: text("usage_unit").notNull(),
    /** Jumlah satuan pakai per 1 satuan beli, mis. 1000 untuk 1 kg = 1000 gram. */
    conversionFactor: integer("conversion_factor").notNull().default(1),
    /** Stok gudang dalam satuan pakai. */
    /** Boleh minus: gudang tetap bisa mengirim sebelum stoknya dicatat. */
    stockQty: integer("stock_qty").notNull().default(0),
    /** Tidak dipakai lagi sejak stok gudang dan dapur jadi satu; selalu 0. */
    kitchenStockQty: integer("kitchen_stock_qty").notNull().default(0),
    /** Ambang peringatan stok menipis dalam satuan pakai. */
    minStockQty: integer("min_stock_qty").notNull().default(0),
    /** Biaya rata-rata per 1 satuan pakai dalam sen rupiah (`100 = Rp 1`). */
    avgUnitCostCents: integer("avg_unit_cost_cents").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("raw_materials_name_unique").on(sql`lower(${table.name})`),
    index("raw_materials_business_unit_idx").on(table.businessUnitId),
    index("raw_materials_category_idx").on(table.category),
    check(
      "raw_materials_conversion_factor_positive",
      sql`${table.conversionFactor} > 0`,
    ),
    check(
      "raw_materials_kitchen_stock_non_negative",
      sql`${table.kitchenStockQty} >= 0`,
    ),
    check(
      "raw_materials_min_stock_non_negative",
      sql`${table.minStockQty} >= 0`,
    ),
    check(
      "raw_materials_avg_cost_non_negative",
      sql`${table.avgUnitCostCents} >= 0`,
    ),
  ],
);

/** Resep/BOM aktif per produk (1 produk = 1 resep). */
export const productRecipes = pgTable(
  "product_recipes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Jumlah unit produk jadi yang dihasilkan 1 kali masak resep ini. */
    batchYield: integer("batch_yield").notNull().default(1),
    notes: text("notes"),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("product_recipes_product_unique").on(table.productId),
    check("product_recipes_batch_yield_positive", sql`${table.batchYield} > 0`),
  ],
);

export const productRecipeItems = pgTable(
  "product_recipe_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    recipeId: uuid("recipe_id")
      .notNull()
      .references(() => productRecipes.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    /** Kebutuhan bahan dalam satuan pakai per 1 batch resep. */
    qtyRequired: integer("qty_required").notNull(),
  },
  (table) => [
    index("product_recipe_items_recipe_idx").on(table.recipeId),
    index("product_recipe_items_material_idx").on(table.rawMaterialId),
    uniqueIndex("product_recipe_items_recipe_material_unique").on(
      table.recipeId,
      table.rawMaterialId,
    ),
    check(
      "product_recipe_items_qty_required_positive",
      sql`${table.qtyRequired} > 0`,
    ),
  ],
);

/**
 * Batch produksi harian dapur. `qtyRemaining` dipakai alokasi FIFO ke cabang.
 * Biaya bahan dibebankan ke qty layak jual sehingga `unitHpp` mencerminkan
 * tingkat reject riil.
 */
/**
 * Adonan: satu campuran bahan yang dibagi dapur menjadi beberapa menu, mis.
 * Adonan Cimol menjadi Cimol dan Cirambay. Takaran tidak disimpan di sini
 * karena berbeda setiap hari; yang dicatat adalah pemakaian di `dough_batches`.
 */
export const doughs = pgTable(
  "doughs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    notes: text("notes"),
    isActive: boolean("is_active").notNull().default(true),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [uniqueIndex("doughs_name_unique").on(sql`lower(${table.name})`)],
);

/** Bahan yang biasa dipakai adonan; hanya daftar isian, tanpa takaran. */
export const doughMaterials = pgTable(
  "dough_materials",
  {
    doughId: uuid("dough_id")
      .notNull()
      .references(() => doughs.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
  },
  (table) => [
    primaryKey({ columns: [table.doughId, table.rawMaterialId] }),
    index("dough_materials_material_idx").on(table.rawMaterialId),
  ],
);

/** Menu hasil pembagian adonan. Satu menu hanya berasal dari satu adonan. */
export const doughProducts = pgTable(
  "dough_products",
  {
    doughId: uuid("dough_id")
      .notNull()
      .references(() => doughs.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.doughId, table.productId] }),
    uniqueIndex("dough_products_product_unique").on(table.productId),
  ],
);

/**
 * Satu kali membuat adonan. Hasil per menu, bahan, biaya, dan status batal ada
 * di `production_batches` yang menunjuk ke baris ini.
 */
export const doughBatches = pgTable(
  "dough_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    doughId: uuid("dough_id")
      .notNull()
      .references(() => doughs.id, { onDelete: "restrict" }),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("dough_batches_dough_idx").on(table.doughId)],
);

export const productionBatches = pgTable(
  "production_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchCode: text("batch_code").notNull(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    productionDate: timestamp("production_date", { withTimezone: true })
      .notNull()
      .defaultNow(),
    qtyProduced: integer("qty_produced").notNull(),
    qtyRejected: integer("qty_rejected").notNull().default(0),
    /** Sisa stok batch yang belum dialokasikan (FIFO). */
    qtyRemaining: integer("qty_remaining").notNull(),
    /** Total biaya bahan batch dalam rupiah. */
    totalMaterialCost: integer("total_material_cost").notNull().default(0),
    /** HPP per unit layak jual dalam rupiah. */
    unitHpp: integer("unit_hpp").notNull().default(0),
    note: text("note"),
    /** Shift asal bila batch ini retur sisa layak jual (P06). */
    sourceShiftId: uuid("source_shift_id").references(
      () => shifts.id,
      { onDelete: "set null" },
    ),
    /** Adonan asal bila batch ini hasil pembagian satu adonan. */
    doughBatchId: uuid("dough_batch_id").references(() => doughBatches.id, {
      onDelete: "restrict",
    }),
    status: productionBatchStatusEnum("status").notNull().default("ACTIVE"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("production_batches_batch_code_unique").on(table.batchCode),
    index("production_batches_product_idx").on(table.productId),
    index("production_batches_source_shift_idx").on(table.sourceShiftId),
    index("production_batches_dough_batch_idx").on(table.doughBatchId),
    index("production_batches_production_date_idx").on(table.productionDate),
    index("production_batches_status_date_idx").on(
      table.status,
      table.productionDate,
    ),
    check("production_batches_qty_produced_positive", sql`${table.qtyProduced} > 0`),
    check(
      "production_batches_qty_rejected_non_negative",
      sql`${table.qtyRejected} >= 0`,
    ),
    check(
      "production_batches_qty_remaining_valid",
      sql`${table.qtyRemaining} >= 0 and ${table.qtyRemaining} <= ${table.qtyProduced}`,
    ),
    check(
      "production_batches_total_material_cost_non_negative",
      sql`${table.totalMaterialCost} >= 0`,
    ),
    check("production_batches_unit_hpp_non_negative", sql`${table.unitHpp} >= 0`),
    check(
      "production_batches_void_consistent",
      sql`(${table.status} = 'VOID') = (${table.voidedAt} is not null and ${table.voidReason} is not null)`,
    ),
  ],
);

export const productionBatchMaterials = pgTable(
  "production_batch_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => productionBatches.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    /** Pemakaian aktual dalam satuan pakai. */
    qtyUsed: integer("qty_used").notNull(),
    /** Snapshot biaya per satuan pakai dalam sen rupiah saat produksi. */
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
    /** Total biaya bahan ini dalam rupiah. */
    totalCost: integer("total_cost").notNull().default(0),
  },
  (table) => [
    index("production_batch_materials_batch_idx").on(table.batchId),
    index("production_batch_materials_material_idx").on(table.rawMaterialId),
    check("production_batch_materials_qty_used_positive", sql`${table.qtyUsed} > 0`),
    check(
      "production_batch_materials_unit_cost_non_negative",
      sql`${table.unitCostCents} >= 0`,
    ),
    check(
      "production_batch_materials_total_cost_non_negative",
      sql`${table.totalCost} >= 0`,
    ),
  ],
);

export const shifts = pgTable(
  "shifts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Pembuka shift. Semua orang yang ikut (termasuk pembuka) ada di `shift_members`. */
    staffId: uuid("staff_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    status: shiftStatusEnum("status").notNull().default("OPEN"),
    /**
     * Shift darurat yang dibuka staff tanpa paket alokasi admin (H03). Dipakai
     * untuk badge anomali "Tanpa Alokasi Admin" di halaman admin & laporan.
     */
    isFallbackAllocation: boolean("is_fallback_allocation")
      .notNull()
      .default(false),
    openingCash: integer("opening_cash").notNull(),
    closingCash: integer("closing_cash"),
    expectedCash: integer("expected_cash"),
    cashDifference: integer("cash_difference"),
    totalSales: integer("total_sales").notNull().default(0),
    totalCashSales: integer("total_cash_sales").notNull().default(0),
    totalQrisSales: integer("total_qris_sales").notNull().default(0),
    totalTransactions: integer("total_transactions").notNull().default(0),
    totalItemsSold: integer("total_items_sold").notNull().default(0),
    /** Uang kas fisik yang benar-benar diterima/disetor ke admin (L13, AUDIT F04). */
    actualSettlement: integer("actual_settlement"),
    /** Status verifikasi setoran (`null` selama shift masih OPEN). */
    settlementStatus: settlementStatusEnum("settlement_status"),
    settledById: uuid("settled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    settledAt: timestamp("settled_at", { withTimezone: true }),
    /**
     * Tanggal uang setoran fisik benar-benar diterima admin (H07). Dipisah dari
     * `settledAt` (waktu verifikasi sistem) agar setoran H+1/H+2 tercatat jelas.
     */
    settlementReceivedDate: timestamp("settlement_received_date", {
      withTimezone: true,
    }),
    settlementNote: text("settlement_note"),
    /** Jejak terakhir kali admin membuka kembali setoran yang sudah diverifikasi (R06). */
    settlementReopenedAt: timestamp("settlement_reopened_at", {
      withTimezone: true,
    }),
    settlementReopenedById: uuid("settlement_reopened_by_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    settlementReopenReason: text("settlement_reopen_reason"),
    settlementReopenCount: integer("settlement_reopen_count")
      .notNull()
      .default(0),
    notes: text("notes"),
    openedAt: timestamp("opened_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /** Orang yang menutup shift: pembuka, anggota, atau admin (tutup paksa). */
    closedById: uuid("closed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Jejak terakhir kali admin membuka kembali shift yang sudah ditutup (R03). */
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    reopenedById: uuid("reopened_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reopenReason: text("reopen_reason"),
    reopenCount: integer("reopen_count").notNull().default(0),
    /** Shift yang salah dibuka dan dibatalkan sebelum ada transaksi/pengeluaran (R08). */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelReason: text("cancel_reason"),
    /** Shift OPEN yang ditutup paksa oleh admin (AUDIT F05). */
    forceClosedAt: timestamp("force_closed_at", { withTimezone: true }),
    forceClosedById: uuid("force_closed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    forceCloseReason: text("force_close_reason"),
    /**
     * Shift yang lupa ditutup dan ditutup sistem jam 02.00. Selama
     * `closingCash` masih `null`, uang dan barangnya "belum diisi".
     */
    autoClosedAt: timestamp("auto_closed_at", { withTimezone: true }),
    /** Admin yang melengkapi uang dan barang setelah tutup otomatis. */
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedById: uuid("completed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** Pemeriksaan malam "belum absen pulang" sudah dijalankan. */
    attendanceOutCheckedAt: timestamp("attendance_out_checked_at", {
      withTimezone: true,
    }),
  },
  (table) => [
    uniqueIndex("shifts_one_open_per_staff")
      .on(table.staffId)
      .where(sql`${table.status} = 'OPEN'`),
    uniqueIndex("shifts_one_open_per_branch")
      .on(table.branchId)
      .where(sql`${table.status} = 'OPEN'`),
    index("shifts_staff_idx").on(table.staffId),
    index("shifts_branch_idx").on(table.branchId),
    index("shifts_opened_at_idx").on(table.openedAt),
    index("shifts_settlement_pending_idx")
      .on(table.closedAt)
      .where(sql`${table.settlementStatus} = 'PENDING'`),
    check("shifts_opening_cash_non_negative", sql`${table.openingCash} >= 0`),
    check(
      "shifts_closing_cash_non_negative",
      sql`${table.closingCash} is null or ${table.closingCash} >= 0`,
    ),
    check(
      "shifts_actual_settlement_non_negative",
      sql`${table.actualSettlement} is null or ${table.actualSettlement} >= 0`,
    ),
    check(
      "shifts_settlement_status_closed_consistent",
      sql`(${table.status} = 'CLOSED') = (${table.settlementStatus} is not null)`,
    ),
    check(
      "shifts_settlement_verified_consistent",
      sql`(${table.settlementStatus} = 'VERIFIED') = (${table.settledAt} is not null and ${table.actualSettlement} is not null)`,
    ),
    check(
      "shifts_reopen_consistent",
      sql`${table.reopenCount} >= 0 and (${table.reopenedAt} is null) = (${table.reopenReason} is null)`,
    ),
    check(
      "shifts_settlement_reopen_consistent",
      sql`${table.settlementReopenCount} >= 0 and (${table.settlementReopenedAt} is null) = (${table.settlementReopenReason} is null)`,
    ),
    check(
      "shifts_cancel_consistent",
      sql`(${table.status} = 'CANCELLED') = (${table.cancelledAt} is not null and ${table.cancelReason} is not null)`,
    ),
    check(
      "shifts_force_close_consistent",
      sql`(${table.forceClosedAt} is null) = (${table.forceCloseReason} is null)`,
    ),
  ],
);

/** Kategori pengeluaran yang dikelola admin (L11). */
/**
 * Semua orang yang menjalankan shift, termasuk pembukanya. Baris pembuka dan
 * nilai `isActive` dijaga trigger `shifts_sync_members` (migrasi 0041) saat
 * shift dibuat atau statusnya berubah, jadi kode aplikasi hanya mengurus
 * gabung dan keluar.
 */
export const shiftMembers = pgTable(
  "shift_members",
  {
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    /** Shift masih OPEN dan orang ini belum keluar. */
    isActive: boolean("is_active").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Terisi bila anggota keluar sebelum shift ditutup. */
    leftAt: timestamp("left_at", { withTimezone: true }),
    /** Dijadwalkan training: tidak ikut menanggung selisih kas. */
    isTraining: boolean("is_training").notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.shiftId, table.staffId] }),
    uniqueIndex("shift_members_one_active_per_staff")
      .on(table.staffId)
      .where(sql`${table.isActive}`),
    index("shift_members_staff_idx").on(table.staffId),
    check(
      "shift_members_left_not_active",
      sql`${table.leftAt} is null or not ${table.isActive}`,
    ),
  ],
);

/**
 * Absen foto dan lokasi tiap orang saat mulai (`IN`) dan selesai (`OUT`) jaga.
 * Tidak pernah menahan shift: foto atau lokasi yang gagal disimpan sebagai
 * alasan dan menjadi tanda untuk admin.
 */
export const shiftAttendances = pgTable(
  "shift_attendances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    kind: attendanceKindEnum("kind").notNull(),
    /** Jam server, bukan jam HP. */
    recordedAt: timestamp("recorded_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    photoKey: text("photo_key"),
    /** Alasan bila tidak ada foto. */
    photoIssue: text("photo_issue"),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    /** Ketelitian GPS dalam meter menurut HP. */
    accuracyM: integer("accuracy_m"),
    locationIssue: text("location_issue").$type<LocationIssue>(),
    /** Jarak ke titik cabang saat absen; `null` bila titiknya belum ada. */
    distanceM: integer("distance_m"),
    /** Jam buka/tutup cabang `HH:MM` yang berlaku saat absen. */
    scheduledTime: text("scheduled_time"),
    /** Menit terlambat (`IN`) atau pulang lebih awal (`OUT`); 0 = tepat. */
    offMinutes: integer("off_minutes").notNull().default(0),
  },
  (table) => [
    uniqueIndex("shift_attendances_once").on(
      table.shiftId,
      table.staffId,
      table.kind,
    ),
    index("shift_attendances_staff_idx").on(table.staffId),
    check(
      "shift_attendances_photo_or_issue",
      sql`(${table.photoKey} is null) <> (${table.photoIssue} is null)`,
    ),
    check(
      "shift_attendances_location_or_issue",
      sql`(${table.latitude} is null) = (${table.longitude} is null) and (${table.latitude} is null) <> (${table.locationIssue} is null)`,
    ),
  ],
);

export const expenseCategories = pgTable(
  "expense_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /** Batas wajar sekali pengeluaran di kategori ini (L16, AUDIT F01); `null` = pakai batas bawaan. */
    maxAmount: integer("max_amount"),
    /** Bila aktif, staff wajib mengunggah foto struk untuk kategori ini (H02). */
    requireReceiptPhoto: boolean("require_receipt_photo")
      .notNull()
      .default(false),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("expense_categories_name_unique").on(sql`lower(${table.name})`),
    check(
      "expense_categories_max_amount_positive",
      sql`${table.maxAmount} is null or ${table.maxAmount} > 0`,
    ),
  ],
);

/**
 * Orang yang menerima uang harian: akun staff, atau nama tanpa akun aplikasi.
 * Nama akun mengikuti `users`; `name` dipakai bila akunnya tidak ada.
 */
export const wagePeople = pgTable(
  "wage_people",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("wage_people_user_unique").on(table.userId),
    uniqueIndex("wage_people_name_unique")
      .on(sql`lower(${table.name})`)
      .where(sql`${table.userId} is null`),
  ],
);

/**
 * Tarif per orang sejak `startDate`. Yang berlaku pada suatu hari adalah tarif
 * terakhir yang sudah mulai, jadi kenaikan tidak mengubah hitungan lama.
 */
export const wageRates = pgTable(
  "wage_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => wagePeople.id, { onDelete: "cascade" }),
    dailyAmount: integer("daily_amount").notNull(),
    monthlyAmount: integer("monthly_amount").notNull(),
    /** `YYYY-MM-DD` (Asia/Jakarta). */
    startDate: text("start_date").notNull(),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("wage_rates_person_start_unique").on(
      table.personId,
      table.startDate,
    ),
    check(
      "wage_rates_not_negative",
      sql`${table.dailyAmount} >= 0 and ${table.monthlyAmount} >= 0`,
    ),
  ],
);

/** Biaya tetap dapur, mis. gaji satu orang, listrik, atau sewa. Khusus owner. */
export const kitchenCosts = pgTable(
  "kitchen_costs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: text("category").notNull(),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("kitchen_costs_name_unique").on(sql`lower(${table.name})`),
  ],
);

/**
 * Nominal biaya dapur sejak `startMonth`. Yang berlaku adalah baris terakhir
 * yang sudah mulai; semua nominal 0 berarti biayanya sudah berhenti.
 */
export const kitchenCostRates = pgTable(
  "kitchen_cost_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    costId: uuid("cost_id")
      .notNull()
      .references(() => kitchenCosts.id, { onDelete: "cascade" }),
    monthlyAmount: integer("monthly_amount").notNull(),
    /** Uang harian dan jumlah hari kerja sebulan; hanya untuk gaji. */
    dailyAmount: integer("daily_amount").notNull().default(0),
    workDays: integer("work_days").notNull().default(0),
    /** `YYYY-MM` (Asia/Jakarta). */
    startMonth: text("start_month").notNull(),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("kitchen_cost_rates_cost_start_unique").on(
      table.costId,
      table.startMonth,
    ),
    check(
      "kitchen_cost_rates_valid",
      sql`${table.monthlyAmount} >= 0 and ${table.dailyAmount} >= 0 and ${table.workDays} between 0 and 31`,
    ),
  ],
);

/** Satu baris pengaturan dapur. */
export const kitchenSettings = pgTable(
  "kitchen_settings",
  {
    id: integer("id").primaryKey().default(1),
    /** Porsi jadi sehari sebagai pembagi biaya; kosong berarti otomatis. */
    dailyPortions: integer("daily_portions"),
    /** Berapa hari dapur produksi dalam sebulan. */
    productionDays: integer("production_days").notNull().default(30),
  },
  (table) => [
    check("kitchen_settings_single_row", sql`${table.id} = 1`),
    check(
      "kitchen_settings_valid",
      sql`(${table.dailyPortions} is null or ${table.dailyPortions} > 0) and ${table.productionDays} between 1 and 31`,
    ),
  ],
);

/** Harga jual dapur ke gerobak per menu. Tetap sampai owner mengubahnya. */
export const kitchenPrices = pgTable(
  "kitchen_prices",
  {
    productId: uuid("product_id")
      .primaryKey()
      .references(() => products.id, { onDelete: "cascade" }),
    /** Untung yang diinginkan saat harga ditetapkan. */
    margin: integer("margin").notNull(),
    price: integer("price").notNull(),
    updatedById: uuid("updated_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "kitchen_prices_not_negative",
      sql`${table.margin} >= 0 and ${table.price} >= 0`,
    ),
  ],
);

/** Staff menyatakan uang harian seseorang memang tidak diambil hari itu. */
export const wageSkips = pgTable(
  "wage_skips",
  {
    personId: uuid("person_id")
      .notNull()
      .references(() => wagePeople.id, { onDelete: "cascade" }),
    workDate: text("work_date").notNull(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.personId, table.workDate] })],
);

export const shiftExpenses = pgTable(
  "shift_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "restrict" }),
    /** Kosong hanya untuk pengeluaran lama sebelum kategori ada. */
    categoryId: uuid("category_id").references(() => expenseCategories.id, {
      onDelete: "restrict",
    }),
    /** Penginput pengeluaran; kosong berarti pembuka shift. */
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    description: text("description").notNull(),
    amount: integer("amount").notNull(),
    /** Key foto struk privat (`expenses/...`); opsional kecuali diwajibkan kategori (H02). */
    receiptPhotoKey: text("receipt_photo_key"),
    /** Kunci idempotensi dari klien agar kirim ulang tidak mencatat ganda. */
    idempotencyKey: text("idempotency_key"),
    /** Alasan tambahan wajib saat nominal melewati batas wajar kategori/sistem (L16). */
    limitReason: text("limit_reason"),
    /** Ditandai bila nominal melewati batas wajar saat dicatat (L16). */
    isAboveLimit: boolean("is_above_limit").notNull().default(false),
    status: expenseStatusEnum("status").notNull().default("PENDING"),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    /** Jejak terakhir kali keputusan pengeluaran dibuka kembali (R04). */
    reviewReopenedAt: timestamp("review_reopened_at", {
      withTimezone: true,
    }),
    reviewReopenedById: uuid("review_reopened_by_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    reviewReopenReason: text("review_reopen_reason"),
    reviewReopenCount: integer("review_reopen_count").notNull().default(0),
    /** Pengeluaran PENDING yang dibatalkan sebelum diproses admin (R07). */
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelReason: text("cancel_reason"),
    /** Terisi hanya untuk uang harian: penerima, hari kerja, dan tarifnya. */
    wagePersonId: uuid("wage_person_id").references(() => wagePeople.id, {
      onDelete: "restrict",
    }),
    wageDate: text("wage_date"),
    wageRate: integer("wage_rate"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    /** Satu orang hanya menerima uang harian sekali sehari, di cabang mana pun. */
    uniqueIndex("shift_expenses_wage_once_per_day")
      .on(table.wagePersonId, table.wageDate)
      .where(
        sql`${table.wagePersonId} is not null and ${table.status} in ('PENDING', 'APPROVED')`,
      ),
    check(
      "shift_expenses_wage_consistent",
      sql`(${table.wagePersonId} is null) = (${table.wageDate} is null)`,
    ),
    index("shift_expenses_shift_idx").on(table.shiftId),
    index("shift_expenses_created_at_idx").on(table.createdAt),
    index("shift_expenses_category_idx").on(table.categoryId),
    uniqueIndex("shift_expenses_shift_idempotency_unique")
      .on(table.shiftId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index("shift_expenses_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.status} = 'PENDING'`),
    check("shift_expenses_positive_amount", sql`${table.amount} > 0`),
    check(
      "shift_expenses_review_consistent",
      sql`(${table.status} in ('PENDING', 'CANCELLED')) = (${table.reviewedAt} is null)`,
    ),
    check(
      "shift_expenses_reopen_consistent",
      sql`${table.reviewReopenCount} >= 0 and (${table.reviewReopenedAt} is null) = (${table.reviewReopenReason} is null)`,
    ),
    check(
      "shift_expenses_cancel_consistent",
      sql`(${table.status} = 'CANCELLED') = (${table.cancelledAt} is not null and ${table.cancelReason} is not null)`,
    ),
  ],
);

export const shiftStock = pgTable(
  "shift_stock",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    productName: text("product_name").notNull(),
    category: text("category").notNull().default("Snack"),
    unitPrice: integer("unit_price").notNull(),
    /** Snapshot HPP produk saat shift dibuka. */
    unitHpp: integer("unit_hpp").notNull().default(0),
    openingStock: integer("opening_stock").notNull(),
    /** Tambahan stok dari kiriman restock admin; tidak menimpa `openingStock` (H05). */
    restockedQty: integer("restocked_qty").notNull().default(0),
    soldQty: integer("sold_qty").notNull().default(0),
    /** Barang rusak/waste yang dicatat saat tutup shift (H05). */
    wasteQty: integer("waste_qty").notNull().default(0),
    /** Hitung fisik sisa barang saat tutup shift (L13, AUDIT F04); `null` sebelum dihitung. */
    physicalStock: integer("physical_stock"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (table) => [
    index("shift_stock_shift_idx").on(table.shiftId),
    uniqueIndex("shift_stock_shift_product_unique")
      .on(table.shiftId, table.productId)
      .where(sql`${table.productId} is not null`),
    check(
      "shift_stock_total_opening_positive",
      sql`${table.openingStock} >= 0 and (${table.openingStock} + ${table.restockedQty}) > 0`,
    ),
    check("shift_stock_restocked_non_negative", sql`${table.restockedQty} >= 0`),
    check("shift_stock_waste_non_negative", sql`${table.wasteQty} >= 0`),
    check(
      "shift_stock_sold_within_opening",
      sql`${table.soldQty} >= 0 and ${table.soldQty} <= (${table.openingStock} + ${table.restockedQty})`,
    ),
    check(
      "shift_stock_physical_non_negative",
      sql`${table.physicalStock} is null or ${table.physicalStock} >= 0`,
    ),
    check("shift_stock_unit_price_non_negative", sql`${table.unitPrice} >= 0`),
    check("shift_stock_unit_hpp_non_negative", sql`${table.unitHpp} >= 0`),
  ],
);

/**
 * Paket alokasi stok harian dari admin (H03). Model 2 pintu: `branchId` dan
 * `staffId` boleh kosong salah satu, lalu dilengkapi staff saat buka shift.
 * Snapshot item disimpan di `stockAllocationItems` agar perubahan harga/HPP
 * master tidak mengubah paket yang sudah dibagikan.
 */
export const stockAllocations = pgTable(
  "stock_allocations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Tanggal alokasi `YYYY-MM-DD` (Asia/Jakarta). */
    allocationDate: text("allocation_date").notNull(),
    type: stockAllocationTypeEnum("type").notNull().default("INITIAL"),
    /** Boleh null pada Pintu 2 (staff belum pasti cabangnya). */
    branchId: uuid("branch_id").references(() => branches.id, {
      onDelete: "restrict",
    }),
    /** Boleh null pada Pintu 2 (admin belum menentukan siapa yang jaga). */
    staffId: uuid("staff_id").references(() => users.id, {
      onDelete: "restrict",
    }),
    /** Terisi saat paket dipakai membuka shift atau menerima restock. */
    shiftId: uuid("shift_id").references(() => shifts.id, {
      onDelete: "set null",
    }),
    status: stockAllocationStatusEnum("status").notNull().default("PENDING"),
    note: text("note"),
    /** Alasan/catatan laporan selisih terima dari staff. */
    discrepancyNote: text("discrepancy_note"),
    /** Catatan keputusan admin; juga menyimpan alasan pembatalan alokasi. */
    resolveNote: text("resolve_note"),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    receivedById: uuid("received_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedById: uuid("resolved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_allocations_date_status_idx").on(
      table.allocationDate,
      table.status,
    ),
    index("stock_allocations_staff_status_idx").on(table.staffId, table.status),
    index("stock_allocations_branch_status_idx").on(
      table.branchId,
      table.status,
    ),
    index("stock_allocations_shift_idx").on(table.shiftId),
    check(
      "stock_allocations_target_required",
      sql`${table.branchId} is not null or ${table.staffId} is not null`,
    ),
  ],
);

export type StockAllocationFifoDeduction = {
  batchId: string;
  qty: number;
};

export const stockAllocationItems = pgTable(
  "stock_allocation_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allocationId: uuid("allocation_id")
      .notNull()
      .references(() => stockAllocations.id, { onDelete: "cascade" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    /** Batch produksi asal barang (jejak FIFO); null untuk alokasi lama. */
    productionBatchId: uuid("production_batch_id").references(
      () => productionBatches.id,
      { onDelete: "set null" },
    ),
    /**
     * Rincian pemotongan FIFO per batch untuk alokasi ini. Dipertahankan agar
     * pembatalan/koreksi bisa mengembalikan qty ke batch asal yang benar.
     */
    fifoDeductions: jsonb("fifo_deductions")
      .$type<StockAllocationFifoDeduction[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Snapshot nama & harga saat alokasi dibuat. */
    productName: text("product_name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    unitHpp: integer("unit_hpp").notNull().default(0),
    allocatedQty: integer("allocated_qty").notNull(),
    /** Jumlah fisik yang dilaporkan staff saat ada selisih terima. */
    reportedQty: integer("reported_qty"),
    /** Angka final yang disetujui admin setelah resolusi selisih. */
    approvedQty: integer("approved_qty"),
  },
  (table) => [
    index("stock_allocation_items_allocation_idx").on(table.allocationId),
    index("stock_allocation_items_batch_idx").on(table.productionBatchId),
    uniqueIndex("stock_allocation_items_allocation_product_unique").on(
      table.allocationId,
      table.productId,
    ),
    check(
      "stock_allocation_items_allocated_positive",
      sql`${table.allocatedQty} > 0`,
    ),
    check(
      "stock_allocation_items_reported_non_negative",
      sql`${table.reportedQty} is null or ${table.reportedQty} >= 0`,
    ),
    check(
      "stock_allocation_items_approved_non_negative",
      sql`${table.approvedQty} is null or ${table.approvedQty} >= 0`,
    ),
    check(
      "stock_allocation_items_unit_price_non_negative",
      sql`${table.unitPrice} >= 0`,
    ),
    check(
      "stock_allocation_items_unit_hpp_non_negative",
      sql`${table.unitHpp} >= 0`,
    ),
  ],
);

export type StockHandoverItem = {
  productId: string;
  productName: string;
  qty: number;
};

/**
 * Catatan serah terima dagangan antara dapur dan staff cabang. Satu pihak
 * menulis jumlahnya, pihak lain menyetujui dari HP sendiri. Setelah disetujui
 * barangnya menjadi paket di `stockAllocations` (`allocationId`).
 */
export const stockHandovers = pgTable(
  "stock_handovers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Tanggal serah terima `YYYY-MM-DD` (Asia/Jakarta). */
    handoverDate: text("handover_date").notNull(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Staff yang membawa barang ke cabang. */
    recipientId: uuid("recipient_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    items: jsonb("items").$type<StockHandoverItem[]>().notNull(),
    note: text("note"),
    status: stockHandoverStatusEnum("status").notNull().default("PENDING"),
    /** Naik setiap jumlah diubah agar tidak ada yang menyetujui angka lama. */
    version: integer("version").notNull().default(1),
    /** Penulis angka terakhir; yang menyetujui harus orang lain. */
    writtenById: uuid("written_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    /** `true` bila angka terakhir ditulis penerima, `false` bila oleh dapur. */
    writtenByRecipient: boolean("written_by_recipient").notNull(),
    confirmedById: uuid("confirmed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    /** Laporan dapur bahwa jumlahnya beda setelah shift terlanjur dibuka. */
    disputeNote: text("dispute_note"),
    cancelledById: uuid("cancelled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    /**
     * Terisi begitu stok dapur dipotong. `PENDING` dengan alokasi berarti
     * shift dibuka sebelum dapur menyetujui.
     */
    allocationId: uuid("allocation_id").references(() => stockAllocations.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("stock_handovers_date_status_idx").on(
      table.handoverDate,
      table.status,
    ),
    index("stock_handovers_branch_idx").on(table.branchId),
    uniqueIndex("stock_handovers_allocation_unique").on(table.allocationId),
    uniqueIndex("stock_handovers_one_waiting_per_recipient")
      .on(table.recipientId, table.handoverDate)
      .where(sql`${table.status} = 'PENDING' and ${table.allocationId} is null`),
    check(
      "stock_handovers_items_not_empty",
      sql`jsonb_array_length(${table.items}) > 0`,
    ),
  ],
);

export type RestockRequestItem = {
  productId: string;
  productName: string;
  requestedQty: number;
};

export type RestockRequestMaterial = {
  rawMaterialId: string;
  materialName: string;
  category: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  businessUnitId: string | null;
  requestedQty: number;
};

/**
 * Permintaan restock dari staff saat shift berjalan (H05). Produk disimpan
 * di `items`; barang pendukung (minyak, bumbu, kemasan) di `materials`.
 * Admin memenuhinya lewat alokasi bertipe `RESTOCK`.
 */
export const restockRequests = pgTable(
  "restock_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "restrict" }),
    requestedById: uuid("requested_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    items: jsonb("items").$type<RestockRequestItem[]>().notNull(),
    materials: jsonb("materials")
      .$type<RestockRequestMaterial[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    note: text("note"),
    status: restockRequestStatusEnum("status").notNull().default("PENDING"),
    handledById: uuid("handled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    handleNote: text("handle_note"),
    allocationId: uuid("allocation_id").references(() => stockAllocations.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("restock_requests_shift_status_idx").on(
      table.shiftId,
      table.status,
    ),
    index("restock_requests_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("restock_requests_requested_by_idx").on(
      table.requestedById,
      table.createdAt,
    ),
    index("restock_requests_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.status} = 'PENDING'`),
    check(
      "restock_requests_items_not_empty",
      sql`jsonb_array_length(${table.items}) > 0 or jsonb_array_length(${table.materials}) > 0`,
    ),
  ],
);

/**
 * Barang pendukung yang dikirim lewat restock tengah shift. Dipisah dari
 * `stock_allocation_items` karena tidak mengubah stok dagangan shift, tetapi
 * tetap harus dikonfirmasi staff dan dibebankan sebagai biaya cabang.
 */
export const restockMaterialItems = pgTable(
  "restock_material_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    allocationId: uuid("allocation_id")
      .notNull()
      .references(() => stockAllocations.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    materialName: text("material_name").notNull(),
    sentQty: integer("sent_qty").notNull(),
    /** Jumlah fisik yang dilaporkan staff saat selisih terima. */
    reportedQty: integer("reported_qty"),
    /** Angka final yang disetujui admin setelah resolusi selisih. */
    finalQty: integer("final_qty"),
    /** Biaya per satuan pakai saat dikirim (sen rupiah). */
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
  },
  (table) => [
    index("restock_material_items_allocation_idx").on(table.allocationId),
    index("restock_material_items_material_idx").on(table.rawMaterialId),
    uniqueIndex("restock_material_items_allocation_material_unique").on(
      table.allocationId,
      table.rawMaterialId,
    ),
    check(
      "restock_material_items_qty_valid",
      sql`${table.sentQty} > 0 and coalesce(${table.reportedQty}, 0) >= 0 and coalesce(${table.finalQty}, 0) >= 0 and ${table.unitCostCents} >= 0`,
    ),
  ],
);

export type MasterRequestProductPayload = {
  name: string;
  category: string;
  sellPrice: number;
  /** `null` berarti produk bersama lintas unit usaha. */
  businessUnitId?: string | null;
  note?: string;
};

export type MasterRequestBranchPayload = {
  name: string;
  address?: string;
  businessUnitId?: string | null;
  note?: string;
};

export type MasterRequestPayload =
  | MasterRequestProductPayload
  | MasterRequestBranchPayload;

/**
 * Pengajuan data master dari staff (H08). Staff tidak lagi bisa langsung
 * membuat produk/cabang; pengajuan disimpan `PENDING` sampai Admin/Owner
 * menyetujui (record baru dibuat) atau menolak dengan alasan.
 */
export const masterRequests = pgTable(
  "master_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    type: masterRequestTypeEnum("type").notNull(),
    status: masterRequestStatusEnum("status").notNull().default("PENDING"),
    /** Snapshot isian staff; Admin boleh melengkapi/mengoreksi saat review. */
    payload: jsonb("payload").$type<MasterRequestPayload>().notNull(),
    requestedById: uuid("requested_by_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    reviewedById: uuid("reviewed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    reviewNote: text("review_note"),
    /** ID `products.id` atau `branches.id` yang dibuat saat APPROVED. */
    createdEntityId: uuid("created_entity_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("master_requests_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    // Partial index ringan untuk badge counter antrian PENDING (H10).
    index("master_requests_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.status} = 'PENDING'`),
    index("master_requests_requested_by_created_idx").on(
      table.requestedById,
      table.createdAt,
    ),
    check(
      "master_requests_review_consistent",
      sql`(${table.status} = 'PENDING') = (${table.reviewedAt} is null)`,
    ),
  ],
);

/**
 * Master data metode pembayaran (Tunai, QRIS, Transfer Bank, Ojol, dll.).
 * `kind` menentukan aliran akuntansi: `CASH` masuk kewajiban setor kas laci,
 * sedangkan `NON_CASH` masuk antrian rekonsiliasi mutasi.
 */
export const paymentMethods = pgTable(
  "payment_methods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    kind: paymentMethodKindEnum("kind").notNull().default("NON_CASH"),
    /** Wajib unggah foto bukti pembayaran saat dipakai di POS (berlaku untuk NON_CASH). */
    requireProofPhoto: boolean("require_proof_photo").notNull().default(false),
    /** Wajib mengisi nomor referensi/RRN saat dipakai di POS (berlaku untuk NON_CASH). */
    requireReference: boolean("require_reference").notNull().default(false),
    /** Info rekening / instruksi bayar yang ditampilkan kepada kasir di POS. */
    accountInfo: text("account_info"),
    /** Biaya admin / MDR dalam basis points (mis. 70 = 0,70%, 2000 = 20,00%). */
    feePercentBps: integer("fee_percent_bps").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    /** Metode bawaan sistem (`CASH`, `QRIS`): kode dan tipenya dikunci. */
    isSystem: boolean("is_system").notNull().default(false),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("payment_methods_active_sort_idx").on(
      table.isActive,
      table.sortOrder,
      table.name,
    ),
    check(
      "payment_methods_fee_bps_range",
      sql`${table.feePercentBps} >= 0 and ${table.feePercentBps} <= 10000`,
    ),
    check("payment_methods_sort_non_negative", sql`${table.sortOrder} >= 0`),
  ],
);

export const transactions = pgTable(
  "transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shiftId: uuid("shift_id")
      .notNull()
      .references(() => shifts.id, { onDelete: "restrict" }),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    invoiceNumber: text("invoice_number").notNull().unique(),
    paymentMethod: paymentMethodEnum("payment_method").notNull(),
    /** Referensi ke master `payment_methods` + snapshot nama & biaya admin saat transaksi. */
    paymentMethodId: uuid("payment_method_id").references(
      () => paymentMethods.id,
      { onDelete: "restrict" },
    ),
    paymentMethodName: text("payment_method_name"),
    paymentFeeBps: integer("payment_fee_bps").notNull().default(0),
    paymentFeeAmount: integer("payment_fee_amount").notNull().default(0),
    total: integer("total").notNull(),
    /**
     * Bagian tunai pada bayar campur (tunai + satu metode non-tunai). Transaksi
     * campur disimpan sebagai `QRIS` dengan nilai ini > 0; sisanya
     * (`total - splitCashAmount`) non-tunai. Transaksi biasa selalu 0.
     */
    splitCashAmount: integer("split_cash_amount").notNull().default(0),
    cashReceived: integer("cash_received").notNull(),
    changeAmount: integer("change_amount").notNull().default(0),
    /** Nomor referensi / RRN pembayaran QRIS (opsional saat kasir input, ditandai bila kosong). */
    qrisReference: text("qris_reference"),
    /** Key foto bukti QRIS privat (`qris/...`); wajib untuk transaksi QRIS baru (H02). */
    qrisPhotoKey: text("qris_photo_key"),
    /** Status rekonsiliasi QRIS oleh admin (`null` untuk pembayaran CASH). */
    qrisStatus: qrisStatusEnum("qris_status"),
    qrisReviewedById: uuid("qris_reviewed_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    qrisReviewedAt: timestamp("qris_reviewed_at", { withTimezone: true }),
    qrisReviewNote: text("qris_review_note"),
    /** Jejak terakhir kali keputusan rekonsiliasi QRIS dibuka kembali (R05). */
    qrisReopenedAt: timestamp("qris_reopened_at", { withTimezone: true }),
    qrisReopenedById: uuid("qris_reopened_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    qrisReopenReason: text("qris_reopen_reason"),
    qrisReopenCount: integer("qris_reopen_count").notNull().default(0),
    /**
     * Jejak koreksi metode bayar mandiri oleh staff (H06). Metode asli hanya
     * diisi sekali saat perubahan pertama dan tidak ditimpa perubahan berikutnya.
     */
    originalPaymentMethod: paymentMethodEnum("original_payment_method"),
    /** Bagian tunai saat transaksi pertama dicatat, bila awalnya bayar campur. */
    originalSplitCashAmount: integer("original_split_cash_amount")
      .notNull()
      .default(0),
    /** Cara bayar tepat sebelum koreksi terakhir (`CASH`/`QRIS`/`SPLIT`). */
    paymentMethodChangedFrom: text("payment_method_changed_from").$type<
      "CASH" | "QRIS" | "SPLIT"
    >(),
    paymentMethodChangedAt: timestamp("payment_method_changed_at", {
      withTimezone: true,
    }),
    paymentMethodChangedById: uuid("payment_method_changed_by_id").references(
      () => users.id,
      { onDelete: "set null" },
    ),
    paymentMethodChangeReason: text("payment_method_change_reason"),
    paymentMethodChangeCount: integer("payment_method_change_count")
      .notNull()
      .default(0),
    /** Kunci idempotensi dari klien agar kirim ulang tidak mencatat ganda. */
    idempotencyKey: text("idempotency_key"),
    note: text("note"),
    status: transactionStatusEnum("status").notNull().default("COMPLETED"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("transactions_shift_idx").on(table.shiftId),
    index("transactions_created_at_idx").on(table.createdAt),
    index("transactions_branch_idx").on(table.branchId),
    index("transactions_payment_method_id_idx").on(table.paymentMethodId),
    index("transactions_staff_created_at_idx").on(table.staffId, table.createdAt),
    uniqueIndex("transactions_shift_idempotency_unique")
      .on(table.shiftId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    index("transactions_qris_pending_idx")
      .on(table.createdAt)
      .where(sql`${table.qrisStatus} = 'PENDING'`),
    check("transactions_total_positive", sql`${table.total} > 0`),
    check(
      "transactions_split_cash_valid",
      sql`${table.splitCashAmount} = 0 or (${table.splitCashAmount} > 0 and ${table.splitCashAmount} < ${table.total} and ${table.paymentMethod} = 'QRIS')`,
    ),
    check(
      "transactions_original_split_cash_valid",
      sql`${table.originalSplitCashAmount} = 0 or (${table.originalSplitCashAmount} > 0 and ${table.originalSplitCashAmount} < ${table.total} and ${table.originalPaymentMethod} = 'QRIS')`,
    ),
    check(
      "transactions_payment_changed_from_valid",
      sql`${table.paymentMethodChangedFrom} is null or ${table.paymentMethodChangedFrom} in ('CASH', 'QRIS', 'SPLIT')`,
    ),
    check(
      "transactions_cash_covers_total",
      sql`${table.cashReceived} >= ${table.total}`,
    ),
    check(
      "transactions_change_consistent",
      sql`${table.changeAmount} = ${table.cashReceived} - ${table.total}`,
    ),
    check(
      "transactions_qris_status_method_consistent",
      sql`(${table.paymentMethod} = 'QRIS') = (${table.qrisStatus} is not null)`,
    ),
    check(
      "transactions_qris_ref_only_qris",
      sql`${table.paymentMethod} = 'QRIS' or ${table.qrisReference} is null`,
    ),
    check(
      "transactions_qris_photo_only_qris",
      sql`${table.paymentMethod} = 'QRIS' or ${table.qrisPhotoKey} is null`,
    ),
    check(
      "transactions_qris_review_consistent",
      sql`(${table.qrisStatus} is null or ${table.qrisStatus} = 'PENDING') = (${table.qrisReviewedAt} is null)`,
    ),
    check(
      "transactions_void_consistent",
      sql`(${table.status} = 'VOID') = (${table.voidedAt} is not null and ${table.voidReason} is not null)`,
    ),
    check(
      "transactions_qris_reopen_consistent",
      sql`${table.qrisReopenCount} >= 0 and (${table.qrisReopenedAt} is null) = (${table.qrisReopenReason} is null)`,
    ),
    check(
      "transactions_payment_method_change_count_non_negative",
      sql`${table.paymentMethodChangeCount} >= 0`,
    ),
    check(
      "transactions_payment_fee_non_negative",
      sql`${table.paymentFeeBps} >= 0 and ${table.paymentFeeBps} <= 10000 and ${table.paymentFeeAmount} >= 0`,
    ),
  ],
);

export const transactionItems = pgTable(
  "transaction_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    transactionId: uuid("transaction_id")
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    shiftStockId: uuid("shift_stock_id")
      .notNull()
      .references(() => shiftStock.id, { onDelete: "restrict" }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "set null",
    }),
    productName: text("product_name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    /** Snapshot HPP dari shift_stock saat transaksi dibuat. */
    unitHpp: integer("unit_hpp").notNull().default(0),
    quantity: integer("quantity").notNull(),
    subtotal: integer("subtotal").notNull(),
  },
  (table) => [
    index("transaction_items_transaction_idx").on(table.transactionId),
    index("transaction_items_stock_idx").on(table.shiftStockId),
    check("transaction_items_quantity_positive", sql`${table.quantity} > 0`),
    check("transaction_items_unit_price_non_negative", sql`${table.unitPrice} >= 0`),
    check("transaction_items_unit_hpp_non_negative", sql`${table.unitHpp} >= 0`),
    check(
      "transaction_items_subtotal_consistent",
      sql`${table.subtotal} = ${table.unitPrice} * ${table.quantity}`,
    ),
  ],
);

/**
 * Catatan pemasukan/pengeluaran umum di luar shift: bahan baku, sewa, gaji,
 * listrik, pemasukan lain, dll. `branchId` null berarti Pusat / Umum.
 */
export const financeEntries = pgTable(
  "finance_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Tanggal transaksi keuangan (disimpan sebagai tengah hari WIB). */
    entryDate: timestamp("entry_date", { withTimezone: true })
      .notNull()
      .defaultNow(),
    type: financeEntryTypeEnum("type").notNull(),
    category: text("category").notNull(),
    branchId: uuid("branch_id").references(() => branches.id, {
      onDelete: "restrict",
    }),
    /** Unit usaha untuk catatan tingkat unit (opsional; bisa diturunkan dari cabang). */
    businessUnitId: uuid("business_unit_id").references(
      () => businessUnits.id,
      { onDelete: "restrict" },
    ),
    paymentMethod: financePaymentMethodEnum("payment_method")
      .notNull()
      .default("CASH"),
    amount: integer("amount").notNull(),
    description: text("description").notNull(),
    note: text("note"),
    status: financeEntryStatusEnum("status").notNull().default("ACTIVE"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("finance_entries_entry_date_idx").on(table.entryDate),
    index("finance_entries_type_status_date_idx").on(
      table.type,
      table.status,
      table.entryDate,
    ),
    index("finance_entries_branch_idx").on(table.branchId),
    index("finance_entries_business_unit_idx").on(table.businessUnitId),
    check("finance_entries_positive_amount", sql`${table.amount} > 0`),
    check(
      "finance_entries_void_consistent",
      sql`(${table.status} = 'VOID') = (${table.voidedAt} is not null and ${table.voidReason} is not null)`,
    ),
  ],
);

/**
 * Nota belanja bahan baku. Satu nota berisi banyak item di
 * `raw_material_purchase_items`; pembatalan memakai status `VOID` + alasan,
 * bukan hard-delete, agar histori stok & kas tetap utuh.
 */
export const rawMaterialPurchases = pgTable(
  "raw_material_purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseDate: timestamp("purchase_date", { withTimezone: true })
      .notNull()
      .defaultNow(),
    supplierName: text("supplier_name"),
    businessUnitId: uuid("business_unit_id").references(
      () => businessUnits.id,
      { onDelete: "restrict" },
    ),
    paymentMethod: financePaymentMethodEnum("payment_method")
      .notNull()
      .default("CASH"),
    /** Total nota dalam rupiah. */
    totalAmount: integer("total_amount").notNull(),
    /** Key foto nota privat (`purchases/...`) bila diunggah. */
    receiptPhotoKey: text("receipt_photo_key"),
    /** Catatan kas otomatis yang dibuat dari belanja ini (bila dipilih). */
    financeEntryId: uuid("finance_entry_id").references(
      () => financeEntries.id,
      { onDelete: "set null" },
    ),
    note: text("note"),
    status: purchaseStatusEnum("status").notNull().default("ACTIVE"),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedById: uuid("voided_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    voidReason: text("void_reason"),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("raw_material_purchases_purchase_date_idx").on(table.purchaseDate),
    index("raw_material_purchases_business_unit_idx").on(table.businessUnitId),
    index("raw_material_purchases_status_date_idx").on(
      table.status,
      table.purchaseDate,
    ),
    check(
      "raw_material_purchases_total_amount_positive",
      sql`${table.totalAmount} > 0`,
    ),
    check(
      "raw_material_purchases_void_consistent",
      sql`(${table.status} = 'VOID') = (${table.voidedAt} is not null and ${table.voidReason} is not null)`,
    ),
  ],
);

export const rawMaterialPurchaseItems = pgTable(
  "raw_material_purchase_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    purchaseId: uuid("purchase_id")
      .notNull()
      .references(() => rawMaterialPurchases.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    /** Jumlah dalam satuan beli; boleh desimal, mis. 2,5 kg. */
    purchaseQty: numeric("purchase_qty", {
      precision: 12,
      scale: 3,
      mode: "number",
    }).notNull(),
    /** `purchaseQty * conversionFactor` dalam satuan pakai. */
    usageQty: integer("usage_qty").notNull(),
    /** Total harga item dalam rupiah. */
    totalCost: integer("total_cost").notNull(),
    /** Biaya per 1 satuan pakai dalam sen rupiah. */
    unitCostCents: integer("unit_cost_cents").notNull(),
  },
  (table) => [
    index("raw_material_purchase_items_purchase_idx").on(table.purchaseId),
    index("raw_material_purchase_items_material_idx").on(table.rawMaterialId),
    check(
      "raw_material_purchase_items_purchase_qty_positive",
      sql`${table.purchaseQty} > 0`,
    ),
    check(
      "raw_material_purchase_items_usage_qty_positive",
      sql`${table.usageQty} > 0`,
    ),
    check(
      "raw_material_purchase_items_total_cost_positive",
      sql`${table.totalCost} > 0`,
    ),
    check(
      "raw_material_purchase_items_unit_cost_non_negative",
      sql`${table.unitCostCents} >= 0`,
    ),
  ],
);

/**
 * Buku besar mutasi stok bahan baku. Setiap perubahan `raw_materials.stock_qty`
 * (gudang) atau `kitchen_stock_qty` (dapur) wajib menghasilkan satu baris di sini agar kartu stok bisa direkonstruksi.
 */
export const rawMaterialMovements = pgTable(
  "raw_material_movements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    type: rawMaterialMovementTypeEnum("type").notNull(),
    location: stockLocationEnum("location").notNull().default("WAREHOUSE"),
    /** Positif menambah stok, negatif mengurangi; tidak boleh nol. */
    qtyDelta: integer("qty_delta").notNull(),
    /** Saldo di `location` setelah mutasi ini, dalam satuan pakai. */
    balanceAfter: integer("balance_after").notNull(),
    /** Biaya per satuan pakai saat mutasi (sen rupiah). */
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
    /** Jenis dokumen sumber, mis. `PURCHASE`, `PRODUCTION_BATCH`, `MANUAL_ADJUSTMENT`. */
    referenceType: text("reference_type"),
    referenceId: text("reference_id"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("raw_material_movements_material_created_idx").on(
      table.rawMaterialId,
      table.createdAt,
    ),
    index("raw_material_movements_type_idx").on(table.type),
    index("raw_material_movements_reference_idx").on(
      table.referenceType,
      table.referenceId,
    ),
    check("raw_material_movements_qty_delta_non_zero", sql`${table.qtyDelta} <> 0`),
    check(
      "raw_material_movements_balance_non_negative",
      sql`${table.location} = 'WAREHOUSE' or ${table.balanceAfter} >= 0`,
    ),
    check(
      "raw_material_movements_unit_cost_non_negative",
      sql`${table.unitCostCents} >= 0`,
    ),
  ],
);

/**
 * Catatan login gagal untuk pembatasan percobaan. `key` berbentuk
 * `id:<identifier>` atau `ip:<alamat>`. Baris lama dibersihkan otomatis.
 */
export const loginAttempts = pgTable(
  "login_attempts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull(),
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("login_attempts_key_time_idx").on(table.key, table.attemptedAt),
  ],
);

/**
 * Jejak audit untuk aksi sensitif (reversal, keputusan admin). `entityId`
 * sengaja tanpa foreign key karena menunjuk ke tabel berbeda-beda; bertipe
 * teks agar role (mis. `"ADMIN"`) juga bisa menjadi entitas audit.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => users.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    reason: text("reason").notNull(),
    before: jsonb("before").$type<Record<string, unknown>>().notNull(),
    after: jsonb("after").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_entity_idx").on(
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
    index("audit_logs_actor_idx").on(table.actorId, table.createdAt),
    index("audit_logs_created_at_idx").on(table.createdAt),
  ],
);

export type User = typeof users.$inferSelect;
export type StaffRegistration = typeof staffRegistrations.$inferSelect;
export type RolePermission = typeof rolePermissions.$inferSelect;
export type BusinessUnit = typeof businessUnits.$inferSelect;
export type Branch = typeof branches.$inferSelect;
export type Product = typeof products.$inferSelect;
export type Shift = typeof shifts.$inferSelect;
export type ShiftStock = typeof shiftStock.$inferSelect;
export type Transaction = typeof transactions.$inferSelect;
export type TransactionItem = typeof transactionItems.$inferSelect;
export type FinanceEntry = typeof financeEntries.$inferSelect;
export type StockAllocation = typeof stockAllocations.$inferSelect;
export type StockAllocationItem = typeof stockAllocationItems.$inferSelect;
export type StockHandover = typeof stockHandovers.$inferSelect;
export type RestockRequest = typeof restockRequests.$inferSelect;
export type MasterRequest = typeof masterRequests.$inferSelect;
export type PaymentMethod = typeof paymentMethods.$inferSelect;
export type RawMaterial = typeof rawMaterials.$inferSelect;
export type RawMaterialPurchase = typeof rawMaterialPurchases.$inferSelect;
export type RawMaterialPurchaseItem =
  typeof rawMaterialPurchaseItems.$inferSelect;
export type RawMaterialMovement = typeof rawMaterialMovements.$inferSelect;
export type ProductRecipe = typeof productRecipes.$inferSelect;
export type ProductRecipeItem = typeof productRecipeItems.$inferSelect;
export type ProductionBatch = typeof productionBatches.$inferSelect;
export type ProductionBatchMaterial =
  typeof productionBatchMaterials.$inferSelect;

/** Permintaan barang dari dapur ke gudang; stok pindah saat admin mengirim. */
export const kitchenRequests = pgTable(
  "kitchen_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    status: kitchenRequestStatusEnum("status").notNull().default("PENDING"),
    note: text("note"),
    requestedById: uuid("requested_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Admin yang mengirim/menolak, atau peminta yang membatalkan. */
    handledById: uuid("handled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    /** Alasan penolakan, pembatalan, atau catatan pengiriman. */
    handleNote: text("handle_note"),
  },
  (table) => [
    index("kitchen_requests_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
  ],
);

export const kitchenRequestItems = pgTable(
  "kitchen_request_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => kitchenRequests.id, { onDelete: "cascade" }),
    rawMaterialId: uuid("raw_material_id")
      .notNull()
      .references(() => rawMaterials.id, { onDelete: "restrict" }),
    /** Jumlah diminta dalam satuan pakai. */
    requestedQty: integer("requested_qty").notNull(),
    /** Jumlah yang benar-benar dikirim; `null` selama belum dikirim. */
    sentQty: integer("sent_qty"),
  },
  (table) => [
    uniqueIndex("kitchen_request_items_request_material_unique").on(
      table.requestId,
      table.rawMaterialId,
    ),
    index("kitchen_request_items_material_idx").on(table.rawMaterialId),
    check(
      "kitchen_request_items_requested_positive",
      sql`${table.requestedQty} > 0`,
    ),
    check(
      "kitchen_request_items_sent_non_negative",
      sql`${table.sentQty} is null or ${table.sentQty} >= 0`,
    ),
  ],
);

/**
 * Permintaan barang cabang ke gudang, diisi staff saat tutup shift. Dagangan
 * dikirim lewat `stock_allocations`; barang pendukung keluar dari stok gudang
 * dan menjadi biaya cabang pada `handled_at`.
 */
export const outletRequests = pgTable(
  "outlet_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    branchId: uuid("branch_id")
      .notNull()
      .references(() => branches.id, { onDelete: "restrict" }),
    /** Shift yang ditutup saat meminta; kosong bila dibuat admin. */
    shiftId: uuid("shift_id").references(() => shifts.id, {
      onDelete: "set null",
    }),
    /** Tanggal barang dibutuhkan, `YYYY-MM-DD` (Asia/Jakarta). */
    neededDate: text("needed_date").notNull(),
    status: outletRequestStatusEnum("status").notNull().default("PENDING"),
    note: text("note"),
    requestedById: uuid("requested_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** Waktu dan pelaku kirim, tolak, atau batal. */
    handledById: uuid("handled_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    handledAt: timestamp("handled_at", { withTimezone: true }),
    handleNote: text("handle_note"),
    /** Paket dagangan yang dibuat saat permintaan dikirim. */
    allocationId: uuid("allocation_id").references(() => stockAllocations.id, {
      onDelete: "set null",
    }),
    receivedById: uuid("received_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    receivedAt: timestamp("received_at", { withTimezone: true }),
    receiveNote: text("receive_note"),
    resolvedById: uuid("resolved_by_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolveNote: text("resolve_note"),
  },
  (table) => [
    index("outlet_requests_status_created_idx").on(
      table.status,
      table.createdAt,
    ),
    index("outlet_requests_branch_status_idx").on(table.branchId, table.status),
    index("outlet_requests_shift_idx").on(table.shiftId),
    index("outlet_requests_allocation_idx").on(table.allocationId),
  ],
);

/** Satu baris berisi dagangan (pcs) atau barang pendukung (satuan pakai). */
export const outletRequestItems = pgTable(
  "outlet_request_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    requestId: uuid("request_id")
      .notNull()
      .references(() => outletRequests.id, { onDelete: "cascade" }),
    productId: uuid("product_id").references(() => products.id, {
      onDelete: "restrict",
    }),
    rawMaterialId: uuid("raw_material_id").references(() => rawMaterials.id, {
      onDelete: "restrict",
    }),
    requestedQty: integer("requested_qty").notNull(),
    sentQty: integer("sent_qty"),
    /** Hitungan staff saat menerima barang pendukung. */
    receivedQty: integer("received_qty"),
    /** Jumlah yang dibebankan ke cabang setelah barang dicek. */
    finalQty: integer("final_qty"),
    /** Biaya per satuan pakai saat dikirim (sen rupiah); 0 untuk dagangan. */
    unitCostCents: integer("unit_cost_cents").notNull().default(0),
  },
  (table) => [
    uniqueIndex("outlet_request_items_request_product_unique").on(
      table.requestId,
      table.productId,
    ),
    uniqueIndex("outlet_request_items_request_material_unique").on(
      table.requestId,
      table.rawMaterialId,
    ),
    index("outlet_request_items_product_idx").on(table.productId),
    index("outlet_request_items_material_idx").on(table.rawMaterialId),
    check(
      "outlet_request_items_one_kind",
      sql`(${table.productId} is null) <> (${table.rawMaterialId} is null)`,
    ),
    check(
      "outlet_request_items_qty_valid",
      sql`${table.requestedQty} > 0 and coalesce(${table.sentQty}, 0) >= 0 and coalesce(${table.receivedQty}, 0) >= 0 and coalesce(${table.finalQty}, 0) >= 0 and ${table.unitCostCents} >= 0`,
    ),
  ],
);
