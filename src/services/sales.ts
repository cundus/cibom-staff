import { and, eq, gte, inArray, lte, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  shiftStock,
  shifts,
  transactionItems,
  transactions,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import type {
  qrisReviewReopenSchema,
  qrisReviewSchema,
  transactionSchema,
  voidSaleSchema,
} from "@/lib/validation";
import { lockOpenShift } from "@/queries/shifts";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit, requireReversalReason } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type SaleInput = z.infer<typeof transactionSchema>;
type QrisReviewInput = z.infer<typeof qrisReviewSchema>;
type QrisReviewReopenInput = z.infer<typeof qrisReviewReopenSchema>;
type VoidSaleInput = z.infer<typeof voidSaleSchema>;

const INVOICE_CONSTRAINT = "transactions_invoice_number_unique";
const INVOICE_ATTEMPTS = 3;

/** `CBM-YYYYMMDD-XXXXXXXX`: 8 hex acak (~4 miliar kombinasi per hari). */
function newInvoiceNumber() {
  const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 8).toUpperCase();
  return `CBM-${jakartaDateKey().replaceAll("-", "")}-${suffix}`;
}

/** Gabungkan item keranjang dengan shiftStockId yang sama. */
function sumQuantities(items: SaleInput["items"]) {
  const quantities = new Map<string, number>();
  for (const item of items) {
    quantities.set(
      item.shiftStockId,
      (quantities.get(item.shiftStockId) ?? 0) + item.quantity,
    );
  }
  return quantities;
}

/**
 * Catat transaksi penjualan pada shift OPEN milik staff. Stok divalidasi dan
 * dikurangi di bawah kunci shift, dengan guard `soldQty <= openingStock` di
 * database agar tidak oversell walau ada transaksi bersamaan.
 */
export async function createSale(
  shiftId: string,
  staffId: string,
  input: SaleInput,
  idempotencyKey: string | null = null,
) {
  const quantities = sumQuantities(input.items);

  return db.transaction(async (tx) => {
    const shift = await lockOpenShift(tx, shiftId, staffId);
    if (!shift) {
      throw new ServiceError(
        "Shift tidak ditemukan atau sudah ditutup. Muat ulang halaman.",
        409,
      );
    }

    // Klien mengirim ulang request yang sama setelah timeout/jaringan putus.
    // Kunci shift di atas membuat request duplikat menunggu giliran, sehingga
    // pengecekan ini selalu melihat hasil commit request pertama.
    if (idempotencyKey) {
      const [existing] = await tx
        .select({
          id: transactions.id,
          invoiceNumber: transactions.invoiceNumber,
          total: transactions.total,
          paymentMethod: transactions.paymentMethod,
          cashReceived: transactions.cashReceived,
          changeAmount: transactions.changeAmount,
          qrisReference: transactions.qrisReference,
          qrisStatus: transactions.qrisStatus,
          createdAt: transactions.createdAt,
        })
        .from(transactions)
        .where(
          and(
            eq(transactions.shiftId, shiftId),
            eq(transactions.idempotencyKey, idempotencyKey),
          ),
        )
        .limit(1);

      if (existing) {
        const items = await tx
          .select({
            shiftStockId: transactionItems.shiftStockId,
            productName: transactionItems.productName,
            quantity: transactionItems.quantity,
            unitPrice: transactionItems.unitPrice,
            subtotal: transactionItems.subtotal,
          })
          .from(transactionItems)
          .where(eq(transactionItems.transactionId, existing.id));

        return {
          transaction: {
            ...existing,
            createdAt: existing.createdAt.toISOString(),
          },
          items,
          replayed: true,
        };
      }
    }

    const stockRows = await tx
      .select()
      .from(shiftStock)
      .where(
        and(
          eq(shiftStock.shiftId, shiftId),
          inArray(shiftStock.id, [...quantities.keys()]),
        ),
      );
    if (stockRows.length !== quantities.size) {
      throw new ServiceError(
        "Ada produk yang tidak termasuk dalam shift ini. Muat ulang halaman.",
      );
    }

    const lines = stockRows.map((row) => {
      const quantity = quantities.get(row.id) ?? 0;
      const remaining = row.openingStock - row.soldQty;
      if (quantity < 1) throw new ServiceError("Jumlah produk tidak valid.");
      if (quantity > remaining) {
        throw new ServiceError(
          `Stok ${row.productName} tinggal ${remaining}. Kurangi jumlahnya dulu.`,
          409,
        );
      }
      return { row, quantity, subtotal: row.unitPrice * quantity };
    });

    const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
    if (total <= 0) throw new ServiceError("Total transaksi tidak valid.");

    const paymentMethod = input.paymentMethod;
    const cashReceived = paymentMethod === "CASH" ? input.cashReceived : total;
    if (paymentMethod === "CASH" && cashReceived < total) {
      throw new ServiceError(
        "Uang tunai yang diterima belum cukup untuk membayar total.",
      );
    }
    const qrisReference =
      paymentMethod === "QRIS" ? (input.qrisReference ?? null) : null;
    const qrisStatus = paymentMethod === "QRIS" ? "PENDING" : null;

    // Insert di dalam savepoint (transaksi bertingkat) supaya nomor invoice
    // yang bentrok bisa dicoba ulang tanpa membatalkan seluruh transaksi.
    let transaction;
    for (let attempt = 1; ; attempt += 1) {
      try {
        [transaction] = await tx.transaction((savepoint) =>
          savepoint
            .insert(transactions)
            .values({
              shiftId,
              staffId,
              branchId: shift.branchId,
              invoiceNumber: newInvoiceNumber(),
              paymentMethod,
              total,
              cashReceived,
              changeAmount: cashReceived - total,
              qrisReference,
              qrisStatus,
              note: input.note || null,
              idempotencyKey,
            })
            .returning({
              id: transactions.id,
              invoiceNumber: transactions.invoiceNumber,
              total: transactions.total,
              paymentMethod: transactions.paymentMethod,
              cashReceived: transactions.cashReceived,
              changeAmount: transactions.changeAmount,
              qrisReference: transactions.qrisReference,
              qrisStatus: transactions.qrisStatus,
              createdAt: transactions.createdAt,
            }),
        );
        break;
      } catch (error) {
        if (attempt < INVOICE_ATTEMPTS && isUniqueViolation(error, INVOICE_CONSTRAINT)) {
          continue;
        }
        throw error;
      }
    }

    await tx.insert(transactionItems).values(
      lines.map((line) => ({
        transactionId: transaction.id,
        shiftStockId: line.row.id,
        productId: line.row.productId,
        productName: line.row.productName,
        unitPrice: line.row.unitPrice,
        unitHpp: line.row.unitHpp,
        quantity: line.quantity,
        subtotal: line.subtotal,
      })),
    );

    for (const line of lines) {
      const [updated] = await tx
        .update(shiftStock)
        .set({ soldQty: sql`${shiftStock.soldQty} + ${line.quantity}` })
        .where(
          and(
            eq(shiftStock.id, line.row.id),
            lte(
              sql`${shiftStock.soldQty} + ${line.quantity}`,
              shiftStock.openingStock,
            ),
          ),
        )
        .returning({ id: shiftStock.id });

      if (!updated) {
        throw new ServiceError(
          `Stok ${line.row.productName} baru saja berubah. Coba lagi.`,
          409,
        );
      }
    }

    return {
      transaction: {
        ...transaction,
        createdAt: transaction.createdAt.toISOString(),
      },
      items: lines.map((line) => ({
        shiftStockId: line.row.id,
        productName: line.row.productName,
        quantity: line.quantity,
        unitPrice: line.row.unitPrice,
        subtotal: line.subtotal,
      })),
      replayed: false,
    };
  });
}

/**
 * Batalkan transaksi penjualan yang salah input (R02). Hanya untuk shift OPEN;
 * bila shift sudah ditutup, admin harus membuka kembali shift dulu. Stok yang
 * terjual dikembalikan dan transaksi ditandai VOID (tidak dihapus).
 */
export async function voidSale(
  id: string,
  adminId: string,
  input: VoidSaleInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, id))
      .for("update")
      .limit(1);

    if (!transaction) {
      throw new ServiceError("Transaksi tidak ditemukan.", 404);
    }
    if (transaction.status === "VOID") {
      throw new ServiceError("Transaksi ini sudah dibatalkan.", 409);
    }

    const [shift] = await tx
      .select({ id: shifts.id, status: shifts.status })
      .from(shifts)
      .where(eq(shifts.id, transaction.shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift asal transaksi tidak ditemukan.", 409);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Shift sudah ditutup. Buka kembali shift dulu sebelum membatalkan transaksi.",
        409,
      );
    }

    const items = await tx
      .select({
        shiftStockId: transactionItems.shiftStockId,
        productName: transactionItems.productName,
        quantity: transactionItems.quantity,
        subtotal: transactionItems.subtotal,
      })
      .from(transactionItems)
      .where(eq(transactionItems.transactionId, id));

    for (const item of items) {
      const [updated] = await tx
        .update(shiftStock)
        .set({ soldQty: sql`${shiftStock.soldQty} - ${item.quantity}` })
        .where(
          and(
            eq(shiftStock.id, item.shiftStockId),
            gte(shiftStock.soldQty, item.quantity),
          ),
        )
        .returning({ id: shiftStock.id });

      if (!updated) {
        throw new ServiceError(
          `Stok ${item.productName} tidak konsisten. Muat ulang halaman lalu coba lagi.`,
          409,
        );
      }
    }

    const voidedAt = new Date();
    const [updated] = await tx
      .update(transactions)
      .set({
        status: "VOID",
        voidedAt,
        voidedById: adminId,
        voidReason: reason,
      })
      .where(
        and(eq(transactions.id, id), eq(transactions.status, "COMPLETED")),
      )
      .returning({
        id: transactions.id,
        invoiceNumber: transactions.invoiceNumber,
      });

    if (!updated) {
      throw new ServiceError("Transaksi ini baru saja dibatalkan.", 409);
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.SALE_VOID,
        entityType: AUDIT_ENTITY_TYPES.TRANSACTION,
        entityId: id,
        reason,
        before: {
          status: transaction.status,
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          paymentMethod: transaction.paymentMethod,
          total: transaction.total,
          items,
        },
        after: {
          status: "VOID",
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          paymentMethod: transaction.paymentMethod,
          total: transaction.total,
          voidedAt: voidedAt.toISOString(),
          voidedById: adminId,
          reason,
          restoredItems: items.length,
        },
      },
      tx,
    );

    return {
      id,
      invoiceNumber: updated.invoiceNumber,
      status: "VOID" as const,
      voidedAt: voidedAt.toISOString(),
      restoredItems: items.length,
    };
  });
}

/**
 * Rekonsiliasi satu transaksi QRIS yang masih PENDING oleh admin (L12, AUDIT
 * F03). Keputusan final: transaksi yang sudah VERIFIED atau DISPUTED tidak
 * bisa diubah lagi. Admin boleh melengkapi/memperbaiki `qrisReference` saat
 * mencocokkan mutasi.
 *
 * Transaksi QRIS yang ditandai DISPUTED tidak diterima sebagai pembayaran
 * QRIS sah, sehingga nominalnya menambah kewajiban setor final staff.
 */
export async function reviewQrisTransaction(
  id: string,
  reviewerId: string,
  input: QrisReviewInput,
) {
  const [updated] = await db
    .update(transactions)
    .set({
      qrisStatus: input.decision,
      qrisReference:
        input.reference !== undefined ? input.reference : transactions.qrisReference,
      qrisReviewedById: reviewerId,
      qrisReviewedAt: new Date(),
      qrisReviewNote: input.note || null,
    })
    .where(
      and(
        eq(transactions.id, id),
        eq(transactions.paymentMethod, "QRIS"),
        eq(transactions.qrisStatus, "PENDING"),
      ),
    )
    .returning({
      id: transactions.id,
      qrisStatus: transactions.qrisStatus,
      qrisReference: transactions.qrisReference,
      qrisReviewNote: transactions.qrisReviewNote,
      qrisReviewedAt: transactions.qrisReviewedAt,
    });

  if (!updated) {
    const [existing] = await db
      .select({
        id: transactions.id,
        paymentMethod: transactions.paymentMethod,
      })
      .from(transactions)
      .where(eq(transactions.id, id))
      .limit(1);
    if (!existing) {
      throw new ServiceError("Transaksi tidak ditemukan.", 404);
    }
    if (existing.paymentMethod !== "QRIS") {
      throw new ServiceError("Hanya transaksi QRIS yang perlu direkonsiliasi.", 400);
    }
    throw new ServiceError("Transaksi QRIS ini sudah diproses sebelumnya.", 409);
  }

  return {
    ...updated,
    qrisReviewedAt: updated.qrisReviewedAt?.toISOString() ?? null,
  };
}

/**
 * Buka kembali keputusan rekonsiliasi QRIS agar bisa dicocokkan ulang (R05).
 * Transaksi `VOID` tidak bisa dibuka kembali; setoran `VERIFIED` harus
 * dibuka kembali terlebih dahulu (R06).
 */
export async function reopenQrisReview(
  id: string,
  adminId: string,
  input: QrisReviewReopenInput,
) {
  const reason = requireReversalReason(input.reason);

  return db.transaction(async (tx) => {
    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(eq(transactions.id, id))
      .for("update")
      .limit(1);

    if (!transaction) {
      throw new ServiceError("Transaksi tidak ditemukan.", 404);
    }
    if (transaction.status === "VOID") {
      throw new ServiceError(
        "Transaksi ini sudah dibatalkan, rekonsiliasinya tidak perlu dibuka.",
        409,
      );
    }
    if (transaction.paymentMethod !== "QRIS") {
      throw new ServiceError(
        "Hanya transaksi QRIS yang punya keputusan rekonsiliasi.",
        400,
      );
    }
    if (transaction.qrisStatus === "PENDING") {
      throw new ServiceError(
        "Transaksi QRIS ini belum direkonsiliasi.",
        409,
      );
    }

    const [shift] = await tx
      .select({
        id: shifts.id,
        settlementStatus: shifts.settlementStatus,
      })
      .from(shifts)
      .where(eq(shifts.id, transaction.shiftId))
      .for("update")
      .limit(1);
    if (!shift) {
      throw new ServiceError("Shift asal transaksi tidak ditemukan.", 409);
    }
    if (shift.settlementStatus === "VERIFIED") {
      throw new ServiceError(
        "Setoran shift ini sudah diverifikasi. Buka kembali setoran terlebih dahulu.",
        409,
      );
    }

    const reopenedAt = new Date();
    const [updated] = await tx
      .update(transactions)
      .set({
        qrisStatus: "PENDING",
        qrisReviewedById: null,
        qrisReviewedAt: null,
        qrisReviewNote: null,
        qrisReopenedAt: reopenedAt,
        qrisReopenedById: adminId,
        qrisReopenReason: reason,
        qrisReopenCount: sql`${transactions.qrisReopenCount} + 1`,
      })
      .where(
        and(
          eq(transactions.id, id),
          eq(transactions.status, "COMPLETED"),
          ne(transactions.qrisStatus, "PENDING"),
        ),
      )
      .returning({
        id: transactions.id,
        invoiceNumber: transactions.invoiceNumber,
        qrisStatus: transactions.qrisStatus,
        qrisReopenCount: transactions.qrisReopenCount,
      });

    if (!updated) {
      throw new ServiceError("Rekonsiliasi ini baru saja diproses.", 409);
    }

    await recordAudit(
      {
        actorId: adminId,
        action: AUDIT_ACTIONS.QRIS_REVIEW_REOPEN,
        entityType: AUDIT_ENTITY_TYPES.TRANSACTION,
        entityId: id,
        reason,
        before: {
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          qrisStatus: transaction.qrisStatus,
          qrisReference: transaction.qrisReference,
          qrisReviewedAt: transaction.qrisReviewedAt?.toISOString() ?? null,
          qrisReviewedById: transaction.qrisReviewedById,
          qrisReviewNote: transaction.qrisReviewNote,
          qrisReopenCount: transaction.qrisReopenCount,
        },
        after: {
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          qrisStatus: "PENDING",
          qrisReviewedAt: null,
          qrisReviewedById: null,
          qrisReviewNote: null,
          qrisReopenedAt: reopenedAt.toISOString(),
          qrisReopenedById: adminId,
          qrisReopenCount: updated.qrisReopenCount,
          reason,
        },
      },
      tx,
    );

    return {
      id,
      invoiceNumber: updated.invoiceNumber,
      qrisStatus: "PENDING" as const,
      reopenedAt: reopenedAt.toISOString(),
      reopenCount: updated.qrisReopenCount,
    };
  });
}
