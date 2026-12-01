import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  expenseCategories,
  products,
  shiftExpenses,
  shiftStock,
  shifts,
} from "@/db/schema";
import { calculateExpectedCash } from "@/lib/shift-cash";
import type {
  closeShiftSchema,
  openShiftSchema,
  shiftExpenseSchema,
} from "@/lib/validation";
import { isActiveExpenseCategory } from "@/queries/expenses";
import { getShiftTotals, lockOpenShift } from "@/queries/shifts";
import { isUniqueViolation, ServiceError } from "./errors";

type OpenShiftInput = z.infer<typeof openShiftSchema>;
type CloseShiftInput = z.infer<typeof closeShiftSchema>;
type ShiftExpenseInput = z.infer<typeof shiftExpenseSchema>;

const ALREADY_OPEN =
  "Kamu masih punya shift yang berjalan. Tutup dulu sebelum membuka shift baru.";

/**
 * Buka shift baru untuk staff: validasi cabang & produk aktif, lalu simpan
 * shift beserta stok awal. Satu staff hanya boleh punya satu shift OPEN
 * (dijaga juga oleh partial unique index).
 */
export async function openShift(staffId: string, input: OpenShiftInput) {
  try {
    return await db.transaction(async (tx) => {
      const [active] = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.staffId, staffId), eq(shifts.status, "OPEN")))
        .limit(1);
      if (active) throw new ServiceError(ALREADY_OPEN, 409);

      const [branch] = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(and(eq(branches.id, input.branchId), eq(branches.isActive, true)))
        .limit(1);
      if (!branch) {
        throw new ServiceError("Cabang tidak ditemukan atau sudah nonaktif.");
      }

      const uniqueIds = [...new Set(input.items.map((item) => item.productId))];
      if (uniqueIds.length !== input.items.length) {
        throw new ServiceError("Ada produk yang dipilih lebih dari sekali.");
      }

      const productRows = await tx
        .select({
          id: products.id,
          name: products.name,
          category: products.category,
          sellPrice: products.sellPrice,
        })
        .from(products)
        .where(and(inArray(products.id, uniqueIds), eq(products.isActive, true)));
      if (productRows.length !== uniqueIds.length) {
        throw new ServiceError(
          "Beberapa produk tidak tersedia lagi. Muat ulang halaman lalu coba lagi.",
        );
      }
      const productById = new Map(productRows.map((p) => [p.id, p]));

      const [shift] = await tx
        .insert(shifts)
        .values({
          staffId,
          branchId: input.branchId,
          openingCash: input.openingCash,
          status: "OPEN",
        })
        .returning({ id: shifts.id });

      await tx.insert(shiftStock).values(
        input.items.map((item, index) => {
          const product = productById.get(item.productId)!;
          return {
            shiftId: shift.id,
            productId: item.productId,
            productName: product.name,
            category: product.category,
            // Harga selalu dari master, bukan dari request (lihat AUDIT F02).
            unitPrice: product.sellPrice,
            openingStock: item.openingStock,
            sortOrder: index,
          };
        }),
      );

      return shift.id;
    });
  } catch (error) {
    // Hanya index "satu shift OPEN per staff" yang berarti shift ganda; unique
    // violation lain adalah bug dan dibiarkan jadi 500 agar tercatat.
    if (isUniqueViolation(error, "shifts_one_open_per_staff")) {
      throw new ServiceError(ALREADY_OPEN, 409);
    }
    throw error;
  }
}

/**
 * Tutup shift: hitung ulang total dari transaksi & pengeluaran di bawah kunci
 * shift, simpan snapshot, dan hitung selisih kas fisik vs kas seharusnya.
 */
export async function closeShift(
  shiftId: string,
  staffId: string,
  input: CloseShiftInput,
) {
  return db.transaction(async (tx) => {
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError(
        "Shift tidak ditemukan atau sudah ditutup sebelumnya.",
        409,
      );
    }

    const totals = await getShiftTotals(shiftId, tx);
    const expectedCash = calculateExpectedCash(
      shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );
    const cashDifference = input.closingCash - expectedCash;

    const [updated] = await tx
      .update(shifts)
      .set({
        status: "CLOSED",
        closedAt: new Date(),
        closingCash: input.closingCash,
        expectedCash,
        cashDifference,
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
        notes: input.notes || null,
      })
      .where(and(eq(shifts.id, shiftId), eq(shifts.status, "OPEN")))
      .returning({ id: shifts.id });

    if (!updated) {
      throw new ServiceError("Shift baru saja ditutup. Muat ulang halaman.", 409);
    }

    return {
      shiftId,
      totalExpenses: totals.totalExpenses,
      totalSales: totals.totalSales,
      expectedCash,
      closingCash: input.closingCash,
      cashDifference,
    };
  });
}

/**
 * Catat pengeluaran kas pada shift yang masih OPEN milik staff. Pengeluaran
 * baru berstatus PENDING sampai disetujui admin (AUDIT F01): tetap mengurangi
 * kas di laci, tapi belum mengurangi kewajiban setor final.
 */
export async function addShiftExpense(
  shiftId: string,
  staffId: string,
  input: ShiftExpenseInput,
) {
  return db.transaction(async (tx) => {
    // Use the same shift lock as sales and closing to prevent late expenses.
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan atau sudah ditutup.", 409);
    }
    if (!(await isActiveExpenseCategory(input.categoryId))) {
      throw new ServiceError("Kategori tidak tersedia. Muat ulang halaman.", 400, {
        categoryId: "Pilih kategori lain",
      });
    }
    const [created] = await tx
      .insert(shiftExpenses)
      .values({
        shiftId,
        categoryId: input.categoryId,
        description: input.description,
        amount: input.amount,
      })
      .returning();
    const [category] = await tx
      .select({ name: expenseCategories.name })
      .from(expenseCategories)
      .where(eq(expenseCategories.id, input.categoryId))
      .limit(1);
    return {
      id: created.id,
      shiftId: created.shiftId,
      categoryId: created.categoryId,
      categoryName: category?.name ?? null,
      description: created.description,
      amount: created.amount,
      status: created.status,
      reviewNote: created.reviewNote,
      reviewedAt: null,
      createdAt: created.createdAt.toISOString(),
    };
  });
}
