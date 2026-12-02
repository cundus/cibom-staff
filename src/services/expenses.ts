import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { expenseCategories, shiftExpenses } from "@/db/schema";
import type {
  expenseCategorySchema,
  expenseCategoryUpdateSchema,
  expenseReviewSchema,
} from "@/lib/validation";
import {
  expenseCategoryExists,
  isExpenseCategoryNameTaken,
} from "@/queries/expenses";
import { onUniqueViolation, ServiceError } from "./errors";

type CategoryInput = z.infer<typeof expenseCategorySchema>;
type CategoryUpdateInput = z.infer<typeof expenseCategoryUpdateSchema>;
type ReviewInput = z.infer<typeof expenseReviewSchema>;

const NAME_TAKEN = "Nama kategori sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

const categoryColumns = {
  id: expenseCategories.id,
  name: expenseCategories.name,
  maxAmount: expenseCategories.maxAmount,
  isActive: expenseCategories.isActive,
  sortOrder: expenseCategories.sortOrder,
};

/** Tambah kategori pengeluaran (admin). */
export async function createExpenseCategory(input: CategoryInput, createdById: string) {
  if (await isExpenseCategoryNameTaken(input.name)) throw nameTaken();
  const [category] = await onUniqueViolation(
    () =>
      db
        .insert(expenseCategories)
        .values({
          name: input.name,
          maxAmount: input.maxAmount ?? null,
          sortOrder: input.sortOrder ?? 0,
          createdById,
        })
        .returning(categoryColumns),
    nameTaken,
  );
  return category;
}

/**
 * Ubah kategori. Kategori nonaktif tidak bisa dipilih staff, tapi pengeluaran
 * lama tetap memakainya (tidak dihapus).
 */
export async function updateExpenseCategory(id: string, input: CategoryUpdateInput) {
  if (!(await expenseCategoryExists(id))) {
    throw new ServiceError("Kategori tidak ditemukan.", 404);
  }
  if (await isExpenseCategoryNameTaken(input.name, id)) throw nameTaken();
  const [category] = await onUniqueViolation(
    () =>
      db
        .update(expenseCategories)
        .set({
          name: input.name,
          maxAmount: input.maxAmount ?? null,
          sortOrder: input.sortOrder ?? 0,
          isActive: input.isActive,
          updatedAt: new Date(),
        })
        .where(eq(expenseCategories.id, id))
        .returning(categoryColumns),
    nameTaken,
  );
  return category;
}

/**
 * Setujui atau tolak pengeluaran yang masih PENDING (AUDIT F01). Keputusan
 * final: pengeluaran yang sudah diproses tidak bisa diubah lagi.
 *
 * Pengeluaran yang ditolak tidak lagi mengurangi kas seharusnya. Bila shift
 * sudah ditutup, nominalnya menjadi kekurangan setor (lihat laporan *Kas &
 * setoran*).
 */
export async function reviewExpense(id: string, reviewerId: string, input: ReviewInput) {
  const [updated] = await db
    .update(shiftExpenses)
    .set({
      status: input.decision,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
      reviewNote: input.note || null,
    })
    .where(and(eq(shiftExpenses.id, id), eq(shiftExpenses.status, "PENDING")))
    .returning({
      id: shiftExpenses.id,
      status: shiftExpenses.status,
      reviewNote: shiftExpenses.reviewNote,
      reviewedAt: shiftExpenses.reviewedAt,
    });
  if (!updated) {
    const [exists] = await db
      .select({ id: shiftExpenses.id })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .limit(1);
    throw exists
      ? new ServiceError("Pengeluaran ini sudah diproses sebelumnya.", 409)
      : new ServiceError("Pengeluaran tidak ditemukan.", 404);
  }
  return { ...updated, reviewedAt: updated.reviewedAt?.toISOString() ?? null };
}
