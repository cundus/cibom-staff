import { and, eq, inArray, ne, not, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { expenseCategories, shiftExpenses, shifts } from "@/db/schema";
import type {
  expenseCancelSchema,
  expenseCategorySchema,
  expenseCategoryUpdateSchema,
  expenseReviewReopenSchema,
  expenseReviewSchema,
} from "@/lib/validation";
import {
  hasPermission,
  type Permission,
  type Role,
} from "@/lib/permissions";
import { isWageCategoryName } from "@/lib/wages";
import { expenseOverCash, isExpenseCategoryNameTaken } from "@/queries/expenses";
import { isActiveShiftMember } from "@/queries/shifts";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  recordAudit,
  requireReversalReason,
} from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type CategoryInput = z.infer<typeof expenseCategorySchema>;
type CategoryUpdateInput = z.infer<typeof expenseCategoryUpdateSchema>;
type ReviewInput = z.infer<typeof expenseReviewSchema>;
type ReviewReopenInput = z.infer<typeof expenseReviewReopenSchema>;
type ExpenseCancelInput = z.infer<typeof expenseCancelSchema>;

const NAME_TAKEN = "Nama kategori sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

const categoryColumns = {
  id: expenseCategories.id,
  name: expenseCategories.name,
  maxAmount: expenseCategories.maxAmount,
  requireReceiptPhoto: expenseCategories.requireReceiptPhoto,
  isActive: expenseCategories.isActive,
  sortOrder: expenseCategories.sortOrder,
};

/** Tambah kategori pengeluaran (admin). */
export async function createExpenseCategory(input: CategoryInput, createdById: string) {
  if (await isExpenseCategoryNameTaken(input.name)) throw nameTaken();
  return db.transaction(async (tx) => {
    const [category] = await onUniqueViolation(
      () =>
        tx
          .insert(expenseCategories)
          .values({
            name: input.name,
            maxAmount: input.maxAmount ?? null,
            requireReceiptPhoto: input.requireReceiptPhoto ?? false,
            sortOrder: input.sortOrder ?? 0,
            createdById,
          })
          .returning(categoryColumns),
      nameTaken,
    );

    await recordAudit(
      {
        actorId: createdById,
        action: AUDIT_ACTIONS.EXPENSE_CATEGORY_CREATE,
        entityType: AUDIT_ENTITY_TYPES.EXPENSE_CATEGORY,
        entityId: category.id,
        reason: "Tambah kategori pengeluaran",
        before: {},
        after: {
          name: category.name,
          maxAmount: category.maxAmount,
          requireReceiptPhoto: category.requireReceiptPhoto,
          sortOrder: category.sortOrder,
          isActive: true,
        },
      },
      tx,
    );

    return category;
  });
}

/**
 * Ubah kategori. Kategori nonaktif tidak bisa dipilih staff, tapi pengeluaran
 * lama tetap memakainya (tidak dihapus).
 */
export async function updateExpenseCategory(
  id: string,
  input: CategoryUpdateInput,
  actorId: string,
) {
  if (await isExpenseCategoryNameTaken(input.name, id)) throw nameTaken();
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: expenseCategories.name,
        maxAmount: expenseCategories.maxAmount,
        requireReceiptPhoto: expenseCategories.requireReceiptPhoto,
        sortOrder: expenseCategories.sortOrder,
        isActive: expenseCategories.isActive,
      })
      .from(expenseCategories)
      .where(eq(expenseCategories.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Kategori tidak ditemukan.", 404);
    }
    if (
      isWageCategoryName(existing.name) &&
      !(isWageCategoryName(input.name) && input.isActive)
    ) {
      throw new ServiceError(
        "Kategori Uang harian dipakai otomatis saat tutup shift, jadi tidak bisa diganti nama atau dinonaktifkan.",
        409,
      );
    }

    const [category] = await onUniqueViolation(
      () =>
        tx
          .update(expenseCategories)
          .set({
            name: input.name,
            maxAmount: input.maxAmount ?? null,
            requireReceiptPhoto:
              input.requireReceiptPhoto ?? existing.requireReceiptPhoto,
            sortOrder: input.sortOrder ?? 0,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(expenseCategories.id, id))
          .returning(categoryColumns),
      nameTaken,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.EXPENSE_CATEGORY_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.EXPENSE_CATEGORY,
        entityId: id,
        reason: "Ubah kategori pengeluaran",
        before: existing,
        after: {
          name: category.name,
          maxAmount: category.maxAmount,
          requireReceiptPhoto: category.requireReceiptPhoto,
          sortOrder: category.sortOrder,
          isActive: category.isActive,
        },
      },
      tx,
    );

    return category;
  });
}

/**
 * Setujui atau tolak pengeluaran yang masih PENDING (AUDIT F01). Keputusan
 * final: pengeluaran yang sudah diproses tidak bisa diubah lagi.
 *
 * Pengeluaran yang ditolak tidak lagi mengurangi kas seharusnya. Bila shift
 * sudah ditutup, nominalnya menjadi kekurangan setor (lihat laporan *Kas &
 * setoran*).
 */
export async function reviewExpense(
  id: string,
  reviewerId: string,
  input: ReviewInput,
  /** Setujui massal: yang melebihi uang laci harus dicek satu per satu. */
  { blockOverCash = false }: { blockOverCash?: boolean } = {},
) {
  const [updated] = await db
    .update(shiftExpenses)
    .set({
      status: input.decision,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
      reviewNote: input.note || null,
    })
    .where(
      and(
        eq(shiftExpenses.id, id),
        eq(shiftExpenses.status, "PENDING"),
        blockOverCash ? not(expenseOverCash) : undefined,
      ),
    )
    .returning({
      id: shiftExpenses.id,
      status: shiftExpenses.status,
      reviewNote: shiftExpenses.reviewNote,
      reviewedAt: shiftExpenses.reviewedAt,
    });
  if (!updated) {
    const [exists] = await db
      .select({ status: shiftExpenses.status })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .limit(1);
    if (blockOverCash && exists?.status === "PENDING") {
      throw new ServiceError(
        "Pengeluaran ini melebihi uang tunai shift. Cek nominalnya dan setujui satu per satu.",
        409,
      );
    }
    throw exists
      ? new ServiceError("Pengeluaran ini sudah diproses sebelumnya.", 409)
      : new ServiceError("Pengeluaran tidak ditemukan.", 404);
  }
  return { ...updated, reviewedAt: updated.reviewedAt?.toISOString() ?? null };
}

/**
 * Setujui/tolak beberapa pengeluaran dengan satu UPDATE. Mengembalikan id yang
 * berhasil; sisanya perlu dicek satu per satu untuk pesan kesalahannya.
 */
export async function reviewExpenses(
  ids: string[],
  reviewerId: string,
  input: ReviewInput,
  { blockOverCash = false }: { blockOverCash?: boolean } = {},
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .update(shiftExpenses)
    .set({
      status: input.decision,
      reviewedById: reviewerId,
      reviewedAt: new Date(),
      reviewNote: input.note || null,
    })
    .where(
      and(
        inArray(shiftExpenses.id, ids),
        eq(shiftExpenses.status, "PENDING"),
        blockOverCash ? not(expenseOverCash) : undefined,
      ),
    )
    .returning({ id: shiftExpenses.id });
  return new Set(rows.map((row) => row.id));
}

/**
 * Buka kembali keputusan pengeluaran agar bisa disetujui/ditolak ulang (R04).
 * Hanya sebelum setoran shift diverifikasi; shift boleh sudah tutup karena
 * kewajiban setor final dihitung ulang dari status review.
 */
export async function reopenExpenseReview(
  id: string,
  adminId: string,
  input: ReviewReopenInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [expenseRow] = await tx
      .select({ shiftId: shiftExpenses.shiftId })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .limit(1);
    if (!expenseRow) {
      throw new ServiceError("Pengeluaran tidak ditemukan.", 404);
    }

    // Kunci shift lebih dulu agar tidak balapan dengan verifikasi setoran.
    const [shift] = await tx
      .select({
        id: shifts.id,
        settlementStatus: shifts.settlementStatus,
      })
      .from(shifts)
      .where(eq(shifts.id, expenseRow.shiftId))
      .for("update")
      .limit(1);
    if (!shift) {
      throw new ServiceError("Shift asal pengeluaran tidak ditemukan.", 409);
    }
    if (shift.settlementStatus === "VERIFIED") {
      throw new ServiceError(
        "Setoran shift ini sudah diverifikasi. Buka kembali setoran terlebih dahulu.",
        409,
      );
    }

    const [expense] = await tx
      .select()
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .for("update")
      .limit(1);
    if (!expense) {
      throw new ServiceError("Pengeluaran tidak ditemukan.", 404);
    }
    if (expense.status === "PENDING") {
      throw new ServiceError(
        "Pengeluaran ini belum diproses, jadi belum bisa dibuka kembali.",
        409,
      );
    }
    if (expense.status === "CANCELLED") {
      throw new ServiceError(
        "Pengeluaran ini sudah dibatalkan, bukan keputusan review.",
        409,
      );
    }

    if (expense.wagePersonId && expense.wageDate) {
      const [taken] = await tx
        .select({ id: shiftExpenses.id })
        .from(shiftExpenses)
        .where(
          and(
            eq(shiftExpenses.wagePersonId, expense.wagePersonId),
            eq(shiftExpenses.wageDate, expense.wageDate),
            inArray(shiftExpenses.status, ["PENDING", "APPROVED"]),
            ne(shiftExpenses.id, id),
          ),
        )
        .limit(1);
      if (taken) {
        throw new ServiceError(
          "Uang harian orang ini untuk hari itu sudah tercatat di tempat lain.",
          409,
        );
      }
    }

    const reopenedAt = new Date();
    const [updated] = await tx
      .update(shiftExpenses)
      .set({
        status: "PENDING",
        reviewedById: null,
        reviewedAt: null,
        reviewNote: null,
        reviewReopenedAt: reopenedAt,
        reviewReopenedById: adminId,
        reviewReopenReason: reason,
        reviewReopenCount: sql`${shiftExpenses.reviewReopenCount} + 1`,
      })
      .where(
        and(eq(shiftExpenses.id, id), ne(shiftExpenses.status, "PENDING")),
      )
      .returning({
        id: shiftExpenses.id,
        status: shiftExpenses.status,
        reviewReopenCount: shiftExpenses.reviewReopenCount,
      });

    if (!updated) {
      throw new ServiceError("Pengeluaran ini baru saja diproses.", 409);
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.EXPENSE_REVIEW_REOPEN,
        entityType: AUDIT_ENTITY_TYPES.EXPENSE,
        entityId: id,
        reason,
        before: {
          status: expense.status,
          amount: expense.amount,
          description: expense.description,
          reviewedAt: expense.reviewedAt?.toISOString() ?? null,
          reviewedById: expense.reviewedById,
          reviewNote: expense.reviewNote,
          reviewReopenCount: expense.reviewReopenCount,
        },
        after: {
          status: "PENDING",
          reviewedAt: null,
          reviewedById: null,
          reviewNote: null,
          reviewReopenedAt: reopenedAt.toISOString(),
          reviewReopenedById: adminId,
          reviewReopenCount: updated.reviewReopenCount,
          reason,
        },
      },
      tx,
    );

    return {
      id,
      status: "PENDING" as const,
      reopenedAt: reopenedAt.toISOString(),
      reopenCount: updated.reviewReopenCount,
    };
  });
}

/**
 * Batalkan pengeluaran yang masih PENDING (R07). Staff hanya boleh membatalkan
 * pengeluarannya sendiri; admin boleh membatalkan milik siapa pun. Hanya saat
 * shift masih OPEN — setelah tutup gunakan review/tolak (R04).
 */
export async function cancelExpense(
  id: string,
  actor: { id: string; role: Role; permissions?: readonly Permission[] },
  input: ExpenseCancelInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({ shiftId: shiftExpenses.shiftId })
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .limit(1);
    if (!row) {
      throw new ServiceError("Pengeluaran tidak ditemukan.", 404);
    }

    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
      })
      .from(shifts)
      .where(eq(shifts.id, row.shiftId))
      .for("update")
      .limit(1);
    if (!shift) {
      throw new ServiceError("Shift asal pengeluaran tidak ditemukan.", 409);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Shift sudah ditutup. Buka kembali shift dulu sebelum membatalkan pengeluaran.",
        409,
      );
    }
    if (
      !hasPermission(actor.role, "reversal:manage", actor.permissions) &&
      !(await isActiveShiftMember(tx, shift.id, actor.id))
    ) {
      throw new ServiceError(
        "Kamu hanya bisa membatalkan pengeluaran di shift yang kamu ikuti.",
        403,
      );
    }

    const [expense] = await tx
      .select()
      .from(shiftExpenses)
      .where(eq(shiftExpenses.id, id))
      .for("update")
      .limit(1);
    if (!expense) {
      throw new ServiceError("Pengeluaran tidak ditemukan.", 404);
    }
    if (expense.status !== "PENDING") {
      throw new ServiceError(
        "Hanya pengeluaran yang masih menunggu persetujuan yang bisa dibatalkan.",
        409,
      );
    }

    const cancelledAt = new Date();
    const [updated] = await tx
      .update(shiftExpenses)
      .set({
        status: "CANCELLED",
        cancelledAt,
        cancelledById: actor.id,
        cancelReason: reason,
      })
      .where(
        and(
          eq(shiftExpenses.id, id),
          eq(shiftExpenses.status, "PENDING"),
        ),
      )
      .returning({
        id: shiftExpenses.id,
        status: shiftExpenses.status,
      });

    if (!updated) {
      throw new ServiceError("Pengeluaran ini baru saja diproses.", 409);
    }

    await recordAudit(
      {
        actorId: actor.id,
        action: AUDIT_ACTIONS.EXPENSE_CANCEL,
        entityType: AUDIT_ENTITY_TYPES.EXPENSE,
        entityId: id,
        reason,
        before: {
          status: expense.status,
          amount: expense.amount,
          description: expense.description,
          shiftId: expense.shiftId,
        },
        after: {
          status: "CANCELLED",
          cancelledAt: cancelledAt.toISOString(),
          cancelledById: actor.id,
          reason,
        },
      },
      tx,
    );

    return {
      id,
      status: "CANCELLED" as const,
      cancelledAt: cancelledAt.toISOString(),
    };
  });
}
