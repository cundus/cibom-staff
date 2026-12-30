import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import {
  branches,
  businessUnits,
  expenseCategories,
  materialUnits,
  products,
  shiftExpenses,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
  users,
} from "./schema";

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool);

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function jakartaDateKey(offsetDays = 0) {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function atJakarta(offsetDays: number, hour: number, minute = 0) {
  return new Date(
    `${jakartaDateKey(offsetDays)}T${pad(hour)}:${pad(minute)}:00+07:00`,
  );
}

// Deterministic pseudo-random generator keeps demo reports stable.
function createRandom(seed: number) {
  let value = seed;
  return () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
}

type CatalogItem = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
};

/** Produk khas Cimol (gorengan & snack). */
const cimolCatalog = [
  { name: "Cimol Original", category: "Gorengan", sellPrice: 10_000 },
  { name: "Cimol Keju", category: "Gorengan", sellPrice: 13_000 },
  { name: "Cimol Pedas", category: "Gorengan", sellPrice: 12_000 },
  { name: "Cireng Bumbu Rujak", category: "Gorengan", sellPrice: 10_000 },
  { name: "Pisang Goreng Keju", category: "Gorengan", sellPrice: 12_000 },
  { name: "Tahu Crispy", category: "Gorengan", sellPrice: 10_000 },
  { name: "Sosis Bakar", category: "Gorengan", sellPrice: 15_000 },
  { name: "Kentang Spiral", category: "Snack", sellPrice: 15_000 },
  { name: "Basreng Pedas", category: "Snack", sellPrice: 8_000 },
  { name: "Makaroni Pedas", category: "Snack", sellPrice: 8_000 },
  { name: "Seblak Mini", category: "Snack", sellPrice: 12_000 },
  { name: "Mie Gemez", category: "Snack", sellPrice: 7_000 },
  { name: "Otak-Otak Bakar", category: "Gorengan", sellPrice: 13_000 },
];

/** Produk khas gerobak Jasuke. */
const jasukeCatalog = [
  { name: "Jasuke Original", category: "Lainnya", sellPrice: 10_000 },
  { name: "Jasuke Keju Lumer", category: "Lainnya", sellPrice: 15_000 },
  { name: "Jasuke Cokelat Keju", category: "Lainnya", sellPrice: 16_000 },
];

/** Produk bersama lintas unit usaha (`businessUnitId: null`). */
const sharedCatalog = [
  { name: "Es Teh Jumbo", category: "Minuman", sellPrice: 5_000 },
  { name: "Lemon Tea", category: "Minuman", sellPrice: 8_000 },
  { name: "Es Jeruk", category: "Minuman", sellPrice: 8_000 },
  { name: "Air Mineral", category: "Minuman", sellPrice: 4_000 },
];

/** Katalog efektif per unit usaha: produk unit tersebut + produk bersama. */
let seededCatalogByUnit = new Map<string, CatalogItem[]>();
let invoiceCounter = 1;

function invoiceNumber(date: Date) {
  const dateKey = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
    .format(date)
    .replaceAll("-", "");
  return `CBM-${dateKey}-${String(invoiceCounter++).padStart(3, "0")}`;
}

type SeedShiftOptions = {
  staffId: string;
  branchId: string;
  /** Unit usaha cabang; menentukan katalog produk yang boleh dipakai. */
  businessUnitId: string;
  openedAt: Date;
  closedAt?: Date;
  openingCash: number;
  productOffset: number;
  stockCount: number;
  transactionCount: number;
  seed: number;
  active?: boolean;
  pendingSettlement?: boolean;
};

async function seedShift(options: SeedShiftOptions) {
  const random = createRandom(options.seed);
  const unitCatalog =
    seededCatalogByUnit.get(options.businessUnitId) ?? [];
  if (unitCatalog.length === 0) {
    throw new Error("Katalog produk untuk unit usaha shift belum tersedia.");
  }
  const selected = Array.from({ length: options.stockCount }, (_, index) => {
    const product =
      unitCatalog[(options.productOffset + index) % unitCatalog.length];
    return {
      ...product,
      openingStock: 18 + Math.floor(random() * 22),
    };
  });

  const [shift] = await db
    .insert(shifts)
    .values({
      staffId: options.staffId,
      closedById: options.active ? null : options.staffId,
      branchId: options.branchId,
      status: options.active ? "OPEN" : "CLOSED",
      settlementStatus: options.active ? null : "PENDING",
      openingCash: options.openingCash,
      openedAt: options.openedAt,
      closedAt: options.closedAt,
    })
    .returning();

  const stockRows = await db
    .insert(shiftStock)
    .values(
      selected.map((item, index) => ({
        shiftId: shift.id,
        productId: item.id,
        productName: item.name,
        category: item.category,
        unitPrice: item.sellPrice,
        openingStock: item.openingStock,
        sortOrder: index,
      })),
    )
    .returning();

  let totalSales = 0;
  let totalCashSales = 0;
  let totalQrisSales = 0;
  let totalItemsSold = 0;

  for (let t = 0; t < options.transactionCount; t++) {
    const available = stockRows.filter(
      (row) => row.soldQty < row.openingStock,
    );
    if (available.length === 0) break;

    const lineCount = 1 + Math.floor(random() * 3);
    const chosen = [...available]
      .sort(() => random() - 0.5)
      .slice(0, Math.min(lineCount, available.length));

    const lines: {
      row: (typeof stockRows)[number];
      quantity: number;
      subtotal: number;
    }[] = [];

    for (const row of chosen) {
      const maxQty = Math.max(
        1,
        Math.min(row.openingStock - row.soldQty, 3),
      );
      const quantity = 1 + Math.floor(random() * maxQty);
      lines.push({
        row,
        quantity,
        subtotal: row.unitPrice * quantity,
      });
    }

    const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
    if (total <= 0) continue;

    const method = random() > 0.27 ? "CASH" : "QRIS";
    const cashReceived =
      method === "CASH"
        ? Math.ceil((total + Math.floor(random() * 4) * 2_000) / 5_000) *
          5_000
        : total;
    const elapsedMinutes = Math.max(
      10,
      Math.min(
        options.closedAt
          ? (options.closedAt.getTime() - options.openedAt.getTime()) /
              60_000 -
              20
          : (Date.now() - options.openedAt.getTime()) / 60_000 - 5,
        600,
      ),
    );
    const createdAt = new Date(
      options.openedAt.getTime() +
        Math.floor((elapsedMinutes * 60_000 * (t + 1)) / (options.transactionCount + 1)),
    );

    const [transaction] = await db
      .insert(transactions)
      .values({
        shiftId: shift.id,
        staffId: options.staffId,
        branchId: options.branchId,
        invoiceNumber: invoiceNumber(createdAt),
        paymentMethod: method,
        total,
        cashReceived,
        changeAmount: cashReceived - total,
        qrisReference:
          method === "QRIS" && random() > 0.3
            ? `RRN${String(100_000_000 + Math.floor(random() * 899_999_999))}`
            : null,
        qrisStatus:
          method === "QRIS" ? (options.active ? "PENDING" : "VERIFIED") : null,
        qrisReviewedAt: method === "QRIS" && !options.active ? createdAt : null,
        createdAt,
      })
      .returning();

    await db.insert(transactionItems).values(
      lines.map((line) => ({
        transactionId: transaction.id,
        shiftStockId: line.row.id,
        productId: line.row.productId,
        productName: line.row.productName,
        unitPrice: line.row.unitPrice,
        quantity: line.quantity,
        subtotal: line.subtotal,
      })),
    );

    for (const line of lines) {
      await db
        .update(shiftStock)
        .set({ soldQty: sql`${shiftStock.soldQty} + ${line.quantity}` })
        .where(eq(shiftStock.id, line.row.id));
      line.row.soldQty += line.quantity;
    }

    totalSales += total;
    totalItemsSold += lines.reduce((sum, line) => sum + line.quantity, 0);
    if (method === "CASH") totalCashSales += total;
    else totalQrisSales += total;
  }

  if (!options.active) {
    const expectedCash = options.openingCash + totalCashSales;
    const difference = [
      0,
      0,
      0,
      0,
      -2_000,
      -5_000,
      1_000,
    ][Math.floor(random() * 7)];
    const closingCash = expectedCash + difference;
    for (const row of stockRows) {
      const recorded = Math.max(0, row.openingStock - row.soldQty);
      const stockDelta = random() > 0.92 && recorded > 0 ? -1 : 0;
      await db
        .update(shiftStock)
        .set({ physicalStock: recorded + stockDelta })
        .where(eq(shiftStock.id, row.id));
    }
    await db
      .update(shifts)
      .set({
        closingCash,
        expectedCash,
        cashDifference: difference,
        settlementStatus: options.pendingSettlement ? "PENDING" : "VERIFIED",
        actualSettlement: options.pendingSettlement ? null : closingCash,
        settledAt: options.pendingSettlement ? null : (options.closedAt ?? new Date()),
        totalSales,
        totalCashSales,
        totalQrisSales,
        totalTransactions: options.transactionCount,
        totalItemsSold,
        notes:
          difference === 0
            ? "Tutup shift sesuai perhitungan kas."
            : "Ada selisih kas, sudah dicek bersama pemilik.",
      })
      .where(eq(shifts.id, shift.id));
  }

  return shift;
}

/**
 * Seed menghapus SEMUA data (TRUNCATE) lalu membuat akun demo dengan password
 * publik. Hanya boleh jalan ke database lokal.
 */
function assertLocalDatabase() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL belum diisi.");
  if (process.env.NODE_ENV === "production") {
    throw new Error("Seed ditolak: NODE_ENV=production.");
  }
  const host = new URL(url).hostname;
  const localHosts = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
  if (!localHosts.has(host) && !process.argv.includes("--force-local")) {
    throw new Error(
      `Seed ditolak: host database "${host}" bukan localhost. ` +
        "Jika ini memang database lokal (mis. container), jalankan dengan --force-local.",
    );
  }
}

async function main() {
  assertLocalDatabase();
  console.log("Seeding CIBOM demo data...");

  await db.execute(sql`
    TRUNCATE TABLE
      shift_expenses,
      expense_categories,
      transaction_items,
      transactions,
      shift_stock,
      shifts,
      products,
      branches,
      business_units,
      users
    RESTART IDENTITY CASCADE
  `);

  // TRUNCATE users CASCADE ikut mengosongkan satuan bawaan migrasi 0037.
  await db
    .insert(materialUnits)
    .values(
      ["kg", "gram", "liter", "ml", "pcs", "lembar", "bungkus", "pak", "dus", "ikat", "tabung"].map(
        (name) => ({ name }),
      ),
    )
    .onConflictDoNothing();

  const adminPassword = await bcrypt.hash("admin123", 10);
  const staffPassword = await bcrypt.hash("staff123", 10);

  const insertedUsers = await db
    .insert(users)
    .values([
      {
        name: "Bagas Pratama",
        username: "admin",
        email: "admin@cibom.id",
        phone: "081200000001",
        passwordHash: adminPassword,
        role: "OWNER",
      },
      {
        name: "Sari Wulandari",
        username: "sari",
        email: "sari@cibom.id",
        phone: "081200000004",
        passwordHash: adminPassword,
        role: "ADMIN",
      },
      {
        name: "Devi Kurniawan",
        username: "dev",
        email: "dev@cibom.id",
        phone: "081200000005",
        passwordHash: adminPassword,
        role: "DEVELOPER",
      },
      {
        name: "Rina Kartika",
        username: "rina",
        email: "rina@cibom.id",
        phone: "081200000002",
        passwordHash: staffPassword,
        role: "STAFF_PENJUALAN",
      },
      {
        name: "Dimas Saputra",
        username: "dimas",
        email: "dimas@cibom.id",
        phone: "081200000003",
        passwordHash: staffPassword,
        role: "STAFF_PENJUALAN",
      },
      {
        name: "Budi Santoso",
        username: "budi",
        email: "budi@cibom.id",
        phone: "081200000006",
        passwordHash: staffPassword,
        role: "STAFF_PRODUKSI",
      },
    ])
    .returning();

  const admin = insertedUsers.find((user) => user.role === "OWNER")!;
  const rina = insertedUsers.find((user) => user.username === "rina")!;
  const dimas = insertedUsers.find((user) => user.username === "dimas")!;

  const insertedUnits = await db
    .insert(businessUnits)
    .values([
      {
        code: "CIMOL",
        name: "Cimol",
        sortOrder: 0,
        createdById: admin.id,
      },
      {
        code: "JASUKE",
        name: "Jasuke",
        sortOrder: 1,
        createdById: admin.id,
      },
    ])
    .returning();

  const cimolUnit = insertedUnits.find((unit) => unit.code === "CIMOL")!;
  const jasukeUnit = insertedUnits.find((unit) => unit.code === "JASUKE")!;

  const insertedBranches = await db
    .insert(branches)
    .values([
      {
        name: "Mekarwangi",
        address: "Outlet Cimol Mekarwangi",
        businessUnitId: cimolUnit.id,
        createdById: admin.id,
      },
      {
        name: "PSM 04",
        address: "Outlet Cimol PSM 04",
        businessUnitId: cimolUnit.id,
        createdById: admin.id,
      },
      {
        name: "Borma 05",
        address: "Outlet Cimol Borma 05",
        businessUnitId: cimolUnit.id,
        createdById: admin.id,
      },
      {
        name: "Verbas Jasuke",
        address: "Outlet Jasuke Verbas",
        businessUnitId: jasukeUnit.id,
        createdById: admin.id,
      },
      {
        name: "RCM Jasuke",
        address: "Outlet Jasuke RCM",
        businessUnitId: jasukeUnit.id,
        createdById: admin.id,
      },
      {
        name: "Borma Jasuke",
        address: "Outlet Jasuke Borma",
        businessUnitId: jasukeUnit.id,
        createdById: admin.id,
      },
    ])
    .returning();

  const insertedProducts = await db
    .insert(products)
    .values([
      ...cimolCatalog.map((product) => ({
        ...product,
        businessUnitId: cimolUnit.id,
        createdById: admin.id,
      })),
      ...jasukeCatalog.map((product) => ({
        ...product,
        businessUnitId: jasukeUnit.id,
        createdById: admin.id,
      })),
      ...sharedCatalog.map((product) => ({
        ...product,
        businessUnitId: null,
        createdById: admin.id,
      })),
    ])
    .returning();

  const toCatalogItem = (product: (typeof insertedProducts)[number]) => ({
    id: product.id,
    name: product.name,
    category: product.category,
    sellPrice: product.sellPrice,
  });
  seededCatalogByUnit = new Map([
    [
      cimolUnit.id,
      insertedProducts
        .filter(
          (product) =>
            product.businessUnitId === cimolUnit.id ||
            product.businessUnitId === null,
        )
        .map(toCatalogItem),
    ],
    [
      jasukeUnit.id,
      insertedProducts
        .filter(
          (product) =>
            product.businessUnitId === jasukeUnit.id ||
            product.businessUnitId === null,
        )
        .map(toCatalogItem),
    ],
  ]);

  const branchByName = new Map(
    insertedBranches.map((branch) => [branch.name, branch]),
  );
  const branchNamed = (name: string) => {
    const branch = branchByName.get(name);
    if (!branch) throw new Error(`Cabang seed ${name} tidak ditemukan.`);
    return branch;
  };
  const shiftTarget = (name: string) => {
    const branch = branchNamed(name);
    return { branchId: branch.id, businessUnitId: branch.businessUnitId };
  };

  await seedShift({
    staffId: rina.id,
    ...shiftTarget("Mekarwangi"),
    openedAt: atJakarta(-1, 9, 15),
    closedAt: atJakarta(-1, 17, 5),
    openingCash: 200_000,
    productOffset: 0,
    stockCount: 7,
    transactionCount: 8,
    seed: 11,
    pendingSettlement: true,
  });

  await seedShift({
    staffId: dimas.id,
    ...shiftTarget("PSM 04"),
    openedAt: atJakarta(-2, 10, 0),
    closedAt: atJakarta(-2, 18, 0),
    openingCash: 150_000,
    productOffset: 4,
    stockCount: 6,
    transactionCount: 7,
    seed: 24,
  });

  await seedShift({
    staffId: rina.id,
    ...shiftTarget("Borma 05"),
    openedAt: atJakarta(-3, 9, 45),
    closedAt: atJakarta(-3, 16, 30),
    openingCash: 250_000,
    productOffset: 2,
    stockCount: 7,
    transactionCount: 6,
    seed: 37,
  });

  await seedShift({
    staffId: dimas.id,
    ...shiftTarget("Verbas Jasuke"),
    openedAt: atJakarta(-4, 10, 15),
    closedAt: atJakarta(-4, 17, 45),
    openingCash: 200_000,
    productOffset: 6,
    stockCount: 6,
    transactionCount: 5,
    seed: 48,
  });

  await seedShift({
    staffId: rina.id,
    ...shiftTarget("RCM Jasuke"),
    openedAt: atJakarta(-5, 9, 0),
    closedAt: atJakarta(-5, 16, 15),
    openingCash: 150_000,
    productOffset: 8,
    stockCount: 6,
    transactionCount: 7,
    seed: 52,
  });

  await seedShift({
    staffId: dimas.id,
    ...shiftTarget("Borma Jasuke"),
    openedAt: atJakarta(-6, 10, 30),
    closedAt: atJakarta(-6, 18, 10),
    openingCash: 250_000,
    productOffset: 1,
    stockCount: 7,
    transactionCount: 6,
    seed: 63,
  });

  // Kategori awal beserta batas wajar (L11, L16).
  const categories = await db
    .insert(expenseCategories)
    .values(
      [
        ["Uang harian", 1, 200_000],
        ["Bonus", 2, 50_000],
        ["Gas", 3, 50_000],
        ["Bensin & parkir", 4, 50_000],
        ["Kebersihan & sampah", 5, 30_000],
        ["Listrik, lapak & iuran", 6, 100_000],
        ["Beli bahan mendadak", 7, 100_000],
        ["Lainnya", 99, 50_000],
      ].map(([name, sortOrder, maxAmount]) => ({
        name: name as string,
        sortOrder: sortOrder as number,
        maxAmount: maxAmount as number,
        createdById: admin.id,
      })),
    )
    .returning();
  const categoryId = (name: string) =>
    categories.find((category) => category.name === name)!.id;

  const activeShift = await seedShift({
    staffId: dimas.id,
    ...shiftTarget("PSM 04"),
    openedAt: new Date(Date.now() - 2 * 60 * 60 * 1000),
    openingCash: 150_000,
    productOffset: 3,
    stockCount: 6,
    transactionCount: 4,
    seed: 77,
    active: true,
  });

  // Contoh antrian persetujuan: hanya di shift aktif agar snapshot kas shift
  // yang sudah ditutup tetap cocok.
  await db.insert(shiftExpenses).values([
    {
      shiftId: activeShift.id,
      createdById: activeShift.staffId,
      categoryId: categoryId("Beli bahan mendadak"),
      description: "Beli es batu 2 bal",
      amount: 12_000,
      createdAt: new Date(Date.now() - 90 * 60 * 1000),
    },
    {
      shiftId: activeShift.id,
      createdById: activeShift.staffId,
      categoryId: categoryId("Beli bahan mendadak"),
      description: "Plastik kresek dan sedotan",
      amount: 18_500,
      createdAt: new Date(Date.now() - 45 * 60 * 1000),
    },
    {
      shiftId: activeShift.id,
      createdById: activeShift.staffId,
      categoryId: categoryId("Beli bahan mendadak"),
      description: "Beli galon & es batu tambahan akhir pekan",
      amount: 45_000,
      isAboveLimit: true,
      limitReason: "Pesanan minuman ramai sehingga stok es habis total",
      createdAt: new Date(Date.now() - 15 * 60 * 1000),
    },
  ]);

  await pool.end();
  console.log("Seed selesai.");
  console.log("Owner     : admin / admin123");
  console.log("Admin     : sari / admin123");
  console.log("Developer : dev / admin123");
  console.log("Penjualan : rina / staff123");
  console.log("Penjualan : dimas / staff123");
  console.log("Produksi  : budi / staff123");
}

main().catch(async (error) => {
  console.error(error);
  await pool.end();
  process.exit(1);
});
