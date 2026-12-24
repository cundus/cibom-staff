import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  paymentMethods,
  shiftStock,
  shifts,
  transactionItems,
  transactions,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import {
  calculatePaymentFee,
  CASH_TO_QRIS_ANOMALY_THRESHOLD,
  PAYMENT_CORRECTION_WINDOW_MINUTES,
  paymentKind,
} from "@/lib/payment-method";
import { isProofKeyInFolder } from "@/lib/proof-image";
import type {
  changeSalePaymentMethodSchema,
  qrisReviewReopenSchema,
  qrisReviewSchema,
  transactionSchema,
  voidSaleSchema,
} from "@/lib/validation";
import {
  getShiftTotals,
  isActiveShiftMember,
  lockOpenShift,
} from "@/queries/shifts";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit, requireReversalReason } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

export {
  CASH_TO_QRIS_ANOMALY_THRESHOLD,
  PAYMENT_CORRECTION_WINDOW_MINUTES,
};

type SaleInput = z.infer<typeof transactionSchema>;
type QrisReviewInput = z.infer<typeof qrisReviewSchema>;
type QrisReviewReopenInput = z.infer<typeof qrisReviewReopenSchema>;
type VoidSaleInput = z.infer<typeof voidSaleSchema>;
type ChangePaymentMethodInput = z.infer<typeof changeSalePaymentMethodSchema>;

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
 * Bagian tunai bayar campur harus benar-benar sebagian: lebih dari 0 dan
 * kurang dari total. Kalau tidak, itu transaksi tunai atau QRIS biasa.
 */
function assertSplitCash(splitCashAmount: number, total: number) {
  if (splitCashAmount > 0 && splitCashAmount < total) return;
  const message =
    splitCashAmount >= total
      ? "Bagian tunai harus kurang dari total. Kalau semuanya tunai, pilih metode Tunai."
      : "Isi bagian yang dibayar tunai.";
  throw new ServiceError(message, 400, { splitCashAmount: message });
}

/**
 * Catat transaksi penjualan pada shift OPEN yang diikuti staff. Stok divalidasi dan
 * dikurangi di bawah kunci shift, dengan guard
 * `soldQty <= openingStock + restockedQty` di database agar tidak oversell
 * walau ada transaksi bersamaan (H05).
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
        "Transaksi ini belum tersimpan karena shift sudah ditutup atau kamu sudah keluar dari shift. Kalau uangnya sudah diterima, hubungi admin.",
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
          splitCashAmount: transactions.splitCashAmount,
          paymentMethod: transactions.paymentMethod,
          paymentMethodId: transactions.paymentMethodId,
          paymentMethodName: transactions.paymentMethodName,
          cashReceived: transactions.cashReceived,
          changeAmount: transactions.changeAmount,
          qrisReference: transactions.qrisReference,
          qrisPhotoKey: transactions.qrisPhotoKey,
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
      const remaining =
        row.openingStock + row.restockedQty - row.soldQty;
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

    let masterMethod: {
      id: string;
      code: string;
      name: string;
      kind: "CASH" | "NON_CASH";
      requireProofPhoto: boolean;
      requireReference: boolean;
      feePercentBps: number;
    } | null = null;

    if (input.paymentMethodId) {
      const [found] = await tx
        .select({
          id: paymentMethods.id,
          code: paymentMethods.code,
          name: paymentMethods.name,
          kind: paymentMethods.kind,
          requireProofPhoto: paymentMethods.requireProofPhoto,
          requireReference: paymentMethods.requireReference,
          feePercentBps: paymentMethods.feePercentBps,
          isActive: paymentMethods.isActive,
        })
        .from(paymentMethods)
        .where(eq(paymentMethods.id, input.paymentMethodId))
        .limit(1);

      if (!found || !found.isActive) {
        throw new ServiceError(
          "Metode pembayaran tidak tersedia atau sudah dinonaktifkan. Muat ulang halaman.",
          400,
          { paymentMethodId: "Pilih metode pembayaran yang aktif." },
        );
      }
      masterMethod = found;
    } else {
      const [fallback] = await tx
        .select({
          id: paymentMethods.id,
          code: paymentMethods.code,
          name: paymentMethods.name,
          kind: paymentMethods.kind,
          requireProofPhoto: paymentMethods.requireProofPhoto,
          requireReference: paymentMethods.requireReference,
          feePercentBps: paymentMethods.feePercentBps,
        })
        .from(paymentMethods)
        .where(eq(paymentMethods.code, input.paymentMethod))
        .limit(1);
      masterMethod = fallback ?? null;
    }

    const paymentMethod: "CASH" | "QRIS" = masterMethod
      ? masterMethod.kind === "CASH"
        ? "CASH"
        : "QRIS"
      : input.paymentMethod;
    const paymentMethodId = masterMethod?.id ?? null;
    const paymentMethodName =
      masterMethod?.name ?? (paymentMethod === "CASH" ? "Tunai" : "QRIS");
    const paymentFeeBps = masterMethod?.feePercentBps ?? 0;

    const splitCashAmount = input.splitCashAmount;
    if (splitCashAmount > 0) {
      if (paymentMethod === "CASH") {
        throw new ServiceError(
          "Bayar campur perlu satu metode non-tunai untuk sisanya.",
          400,
          { splitCashAmount: "Pilih metode non-tunai untuk sisanya." },
        );
      }
      assertSplitCash(splitCashAmount, total);
    }
    // Biaya admin hanya dikenakan penyedia atas uang yang lewat non-tunai.
    const paymentFeeAmount = calculatePaymentFee(
      total - splitCashAmount,
      paymentFeeBps,
    );

    const cashReceived = paymentMethod === "CASH" ? input.cashReceived : total;
    if (paymentMethod === "CASH" && cashReceived < total) {
      throw new ServiceError(
        "Uang tunai yang diterima belum cukup untuk membayar total.",
      );
    }
    const qrisReference =
      paymentMethod === "QRIS" ? (input.qrisReference ?? null) : null;
    const qrisPhotoKey =
      paymentMethod === "QRIS" ? (input.qrisPhotoKey ?? null) : null;

    if (paymentMethod === "QRIS") {
      const requirePhoto = masterMethod ? masterMethod.requireProofPhoto : true;
      const requireRef = masterMethod ? masterMethod.requireReference : false;

      if (requireRef && !qrisReference) {
        throw new ServiceError(
          `Nomor referensi wajib diisi untuk ${paymentMethodName}.`,
          400,
          { qrisReference: `Nomor referensi wajib diisi untuk ${paymentMethodName}.` },
        );
      }
      if (requirePhoto && !qrisPhotoKey) {
        throw new ServiceError(
          `Foto bukti pembayaran wajib diunggah untuk ${paymentMethodName}.`,
          400,
          { qrisPhotoKey: `Foto bukti pembayaran wajib diunggah untuk ${paymentMethodName}.` },
        );
      }
      if (qrisPhotoKey && !isProofKeyInFolder(qrisPhotoKey, "qris")) {
        throw new ServiceError("Foto bukti pembayaran tidak valid.", 400, {
          qrisPhotoKey: "Unggah ulang foto bukti pembayaran.",
        });
      }
    }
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
              paymentMethodId,
              paymentMethodName,
              paymentFeeBps,
              paymentFeeAmount,
              total,
              splitCashAmount,
              cashReceived,
              changeAmount: cashReceived - total,
              qrisReference,
              qrisPhotoKey,
              qrisStatus,
              note: input.note || null,
              idempotencyKey,
            })
            .returning({
              id: transactions.id,
              invoiceNumber: transactions.invoiceNumber,
              total: transactions.total,
              splitCashAmount: transactions.splitCashAmount,
              paymentMethod: transactions.paymentMethod,
              paymentMethodId: transactions.paymentMethodId,
              paymentMethodName: transactions.paymentMethodName,
              paymentFeeBps: transactions.paymentFeeBps,
              paymentFeeAmount: transactions.paymentFeeAmount,
              cashReceived: transactions.cashReceived,
              changeAmount: transactions.changeAmount,
              qrisReference: transactions.qrisReference,
              qrisPhotoKey: transactions.qrisPhotoKey,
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

    const sold = lines.map(
      (line) => sql`(${line.row.id}::uuid, ${line.quantity}::int)`,
    );
    const { rows: updatedRows } = await tx.execute<{ id: string }>(sql`
      update shift_stock
      set sold_qty = shift_stock.sold_qty + sold.quantity
      from (values ${sql.join(sold, sql`, `)}) as sold(id, quantity)
      where shift_stock.id = sold.id
        and shift_stock.sold_qty + sold.quantity
          <= shift_stock.opening_stock + shift_stock.restocked_qty
      returning shift_stock.id
    `);
    if (updatedRows.length !== lines.length) {
      const updatedIds = new Set(updatedRows.map((row) => row.id));
      const failed = lines.find((line) => !updatedIds.has(line.row.id));
      throw new ServiceError(
        `Stok ${failed?.row.productName ?? "produk"} baru saja berubah. Coba lagi.`,
        409,
      );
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
          splitCashAmount: transaction.splitCashAmount,
          total: transaction.total,
          items,
        },
        after: {
          status: "VOID",
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          paymentMethod: transaction.paymentMethod,
          splitCashAmount: transaction.splitCashAmount,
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
 * Rekonsiliasi beberapa transaksi QRIS dengan satu UPDATE. Mengembalikan id
 * yang berhasil; sisanya perlu dicek satu per satu untuk pesan kesalahannya.
 */
export async function reviewQrisTransactions(
  ids: string[],
  reviewerId: string,
  input: Pick<QrisReviewInput, "decision" | "note">,
): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const rows = await db
    .update(transactions)
    .set({
      qrisStatus: input.decision,
      qrisReviewedById: reviewerId,
      qrisReviewedAt: new Date(),
      qrisReviewNote: input.note || null,
    })
    .where(
      and(
        inArray(transactions.id, ids),
        eq(transactions.paymentMethod, "QRIS"),
        eq(transactions.qrisStatus, "PENDING"),
      ),
    )
    .returning({ id: transactions.id });
  return new Set(rows.map((row) => row.id));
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

/**
 * Metode master (id, nama, biaya admin) yang dipakai setelah koreksi. Prioritas:
 * pilihan kasir, lalu metode non-tunai yang sudah tercatat (snapshot biayanya
 * dipertahankan), lalu metode bawaan sistem (`CASH`/`QRIS`).
 */
async function resolveCorrectedMethod(
  tx: DbExecutor,
  transaction: {
    paymentMethod: "CASH" | "QRIS";
    paymentMethodId: string | null;
    paymentMethodName: string | null;
    paymentFeeBps: number;
  },
  target: "CASH" | "QRIS",
  requestedId: string | undefined,
) {
  const columns = {
    id: paymentMethods.id,
    name: paymentMethods.name,
    kind: paymentMethods.kind,
    feePercentBps: paymentMethods.feePercentBps,
    isActive: paymentMethods.isActive,
  };
  const currentId = transaction.paymentMethodId;

  if (target === "QRIS" && requestedId && requestedId !== currentId) {
    const [requested] = await tx
      .select(columns)
      .from(paymentMethods)
      .where(eq(paymentMethods.id, requestedId))
      .limit(1);
    if (!requested?.isActive || requested.kind !== "NON_CASH") {
      throw new ServiceError(
        "Metode pembayaran tidak tersedia atau sudah dinonaktifkan. Muat ulang halaman.",
        400,
        { paymentMethodId: "Pilih metode non-tunai yang aktif." },
      );
    }
    return {
      paymentMethodId: requested.id,
      paymentMethodName: requested.name,
      paymentFeeBps: requested.feePercentBps,
    };
  }

  if (target === "QRIS" && transaction.paymentMethod === "QRIS" && currentId) {
    const [current] = await tx
      .select(columns)
      .from(paymentMethods)
      .where(eq(paymentMethods.id, currentId))
      .limit(1);
    if (current?.kind === "NON_CASH") {
      return {
        paymentMethodId: currentId,
        paymentMethodName: transaction.paymentMethodName ?? current.name,
        paymentFeeBps: transaction.paymentFeeBps,
      };
    }
  }

  const [system] = await tx
    .select(columns)
    .from(paymentMethods)
    .where(eq(paymentMethods.code, target))
    .limit(1);
  return {
    paymentMethodId: system?.id ?? null,
    paymentMethodName: system?.name ?? (target === "CASH" ? "Tunai" : "QRIS"),
    paymentFeeBps: target === "CASH" ? 0 : (system?.feePercentBps ?? 0),
  };
}

/**
 * Koreksi metode pembayaran mandiri oleh staff di shift itu (H06). Lima
 * pagar: shift OPEN yang diikuti pemanggil, transaksi COMPLETED, maksimal 15 menit,
 * arah wajib lengkap (alasan + bukti QRIS / uang tunai), dan QRIS yang sudah
 * diverifikasi admin harus dibuka kembali lebih dulu. Bisa berpindah antara
 * tunai, QRIS, dan campur, termasuk membetulkan pembagian campur. Semua mutasi
 * + audit berada dalam satu transaksi dengan row lock pada shift & transaksi.
 */
export async function changeSalePaymentMethod(
  shiftId: string,
  transactionId: string,
  staffId: string,
  input: ChangePaymentMethodInput,
) {
  const reason = input.reason.trim();
  if (reason.length < 5) {
    throw new ServiceError("Alasan minimal 5 karakter.", 400, {
      reason: "Tulis alasan minimal 5 karakter",
    });
  }

  return db.transaction(async (tx) => {
    // Kunci shift lebih dulu (urutan yang sama dengan createSale/closeShift)
    // agar koreksi tidak balapan dengan penjualan atau penutupan shift.
    const [shift] = await tx
      .select({
        id: shifts.id,
        status: shifts.status,
      })
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);

    if (!shift) {
      throw new ServiceError("Shift tidak ditemukan.", 404);
    }
    if (shift.status !== "OPEN") {
      throw new ServiceError(
        "Shift sudah ditutup. Koreksi metode bayar hanya bisa saat shift berjalan.",
        409,
      );
    }
    if (!(await isActiveShiftMember(tx, shiftId, staffId))) {
      throw new ServiceError(
        "Kamu hanya bisa mengoreksi transaksi di shift yang kamu ikuti.",
        403,
      );
    }

    const [transaction] = await tx
      .select()
      .from(transactions)
      .where(
        and(
          eq(transactions.id, transactionId),
          eq(transactions.shiftId, shiftId),
        ),
      )
      .for("update")
      .limit(1);

    if (!transaction) {
      throw new ServiceError("Transaksi tidak ditemukan.", 404);
    }
    if (transaction.status === "VOID") {
      throw new ServiceError(
        "Transaksi ini sudah dibatalkan, metode bayarnya tidak bisa diubah.",
        409,
      );
    }

    const now = new Date();
    if (
      now.getTime() - transaction.createdAt.getTime() >
      PAYMENT_CORRECTION_WINDOW_MINUTES * 60 * 1000
    ) {
      throw new ServiceError(
        `Batas waktu ubah metode bayar (${PAYMENT_CORRECTION_WINDOW_MINUTES} menit) sudah lewat. Hubungi Admin.`,
        409,
      );
    }

    const targetMethod = input.targetMethod;
    const currentKind = paymentKind(transaction);
    if (
      targetMethod === currentKind &&
      (targetMethod !== "SPLIT" ||
        (input.splitCashAmount === transaction.splitCashAmount &&
          (!input.paymentMethodId ||
            input.paymentMethodId === transaction.paymentMethodId)))
    ) {
      throw new ServiceError(
        "Metode pembayaran tujuan sama dengan metode saat ini.",
        400,
      );
    }
    if (transaction.qrisStatus === "VERIFIED") {
      throw new ServiceError(
        "Pembayaran QRIS transaksi ini sudah diverifikasi admin. Minta admin membuka kembali rekonsiliasi sebelum mengubahnya.",
        409,
      );
    }

    let paymentUpdate: {
      paymentMethod: "CASH" | "QRIS";
      splitCashAmount: number;
      qrisStatus: "PENDING" | null;
      qrisReference: string | null;
      qrisPhotoKey: string | null;
      cashReceived: number;
      changeAmount: number;
    };

    if (targetMethod === "CASH") {
      if (
        input.cashReceived === undefined ||
        input.cashReceived < transaction.total
      ) {
        throw new ServiceError(
          "Uang tunai yang diterima belum cukup untuk membayar total.",
          400,
          { cashReceived: "Nominal tunai minimal sama dengan total." },
        );
      }

      paymentUpdate = {
        paymentMethod: "CASH",
        splitCashAmount: 0,
        qrisStatus: null,
        qrisReference: null,
        qrisPhotoKey: null,
        cashReceived: input.cashReceived,
        changeAmount: input.cashReceived - transaction.total,
      };
    } else {
      const splitCashAmount =
        targetMethod === "SPLIT" ? (input.splitCashAmount ?? 0) : 0;
      if (targetMethod === "SPLIT") {
        assertSplitCash(splitCashAmount, transaction.total);
      }

      // Bukti yang sudah tersimpan tetap dipakai bila tidak diganti; bukti
      // baru hanya wajib saat asalnya tunai (belum pernah ada buktinya).
      const qrisReference =
        input.qrisReference ?? transaction.qrisReference ?? null;
      const qrisPhotoKey =
        input.qrisPhotoKey ?? transaction.qrisPhotoKey ?? null;
      if (currentKind === "CASH") {
        const fields: Record<string, string> = {};
        if (!qrisReference) {
          fields.qrisReference = "Nomor referensi QRIS wajib diisi.";
        }
        if (!qrisPhotoKey) {
          fields.qrisPhotoKey = "Foto bukti QRIS wajib diunggah.";
        }
        const [message] = Object.values(fields);
        if (message) throw new ServiceError(message, 400, fields);
      }
      if (input.qrisPhotoKey && !isProofKeyInFolder(input.qrisPhotoKey, "qris")) {
        throw new ServiceError("Foto bukti QRIS tidak valid.", 400, {
          qrisPhotoKey: "Unggah ulang foto bukti QRIS.",
        });
      }

      paymentUpdate = {
        paymentMethod: "QRIS",
        splitCashAmount,
        // Nominal yang harus dicocokkan berubah, jadi admin memeriksa lagi.
        qrisStatus: "PENDING",
        qrisReference,
        qrisPhotoKey,
        cashReceived: transaction.total,
        changeAmount: 0,
      };
    }

    const methodSnapshot = await resolveCorrectedMethod(
      tx,
      transaction,
      paymentUpdate.paymentMethod,
      input.paymentMethodId,
    );

    // Metode asli hanya disimpan pada perubahan pertama; perubahan berikutnya
    // (mis. QRIS → CASH → QRIS) tidak menimpa jejak asal transaksi.
    const originalPaymentMethod =
      transaction.originalPaymentMethod ?? transaction.paymentMethod;

    const [updated] = await tx
      .update(transactions)
      .set({
        ...paymentUpdate,
        ...methodSnapshot,
        paymentFeeAmount: calculatePaymentFee(
          paymentUpdate.paymentMethod === "CASH"
            ? 0
            : transaction.total - paymentUpdate.splitCashAmount,
          methodSnapshot.paymentFeeBps,
        ),
        qrisReviewedById: null,
        qrisReviewedAt: null,
        qrisReviewNote: null,
        originalPaymentMethod,
        originalSplitCashAmount: transaction.originalPaymentMethod
          ? transaction.originalSplitCashAmount
          : transaction.splitCashAmount,
        paymentMethodChangedFrom: currentKind,
        paymentMethodChangedAt: now,
        paymentMethodChangedById: staffId,
        paymentMethodChangeReason: reason,
        paymentMethodChangeCount: sql`${transactions.paymentMethodChangeCount} + 1`,
      })
      .where(eq(transactions.id, transactionId))
      .returning({
        id: transactions.id,
        invoiceNumber: transactions.invoiceNumber,
        paymentMethod: transactions.paymentMethod,
        paymentMethodName: transactions.paymentMethodName,
        paymentFeeAmount: transactions.paymentFeeAmount,
        total: transactions.total,
        splitCashAmount: transactions.splitCashAmount,
        cashReceived: transactions.cashReceived,
        changeAmount: transactions.changeAmount,
        qrisReference: transactions.qrisReference,
        qrisPhotoKey: transactions.qrisPhotoKey,
        qrisStatus: transactions.qrisStatus,
        originalPaymentMethod: transactions.originalPaymentMethod,
        paymentMethodChangedFrom: transactions.paymentMethodChangedFrom,
        paymentMethodChangeReason: transactions.paymentMethodChangeReason,
        paymentMethodChangeCount: transactions.paymentMethodChangeCount,
      });

    if (!updated) {
      throw new ServiceError(
        "Transaksi baru saja berubah. Muat ulang halaman lalu coba lagi.",
        409,
      );
    }

    // Segarkan snapshot agregat shift agar kolom total pada shift ikut
    // konsisten (termasuk shift yang pernah dibuka kembali oleh admin).
    const totals = await getShiftTotals(shiftId, tx);
    await tx
      .update(shifts)
      .set({
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
      })
      .where(eq(shifts.id, shiftId));

    await recordAudit(
      {
        actorId: staffId,
        action: AUDIT_ACTIONS.TRANSACTION_PAYMENT_METHOD_CHANGE,
        entityType: AUDIT_ENTITY_TYPES.TRANSACTION,
        entityId: transactionId,
        reason,
        before: {
          invoiceNumber: transaction.invoiceNumber,
          shiftId: transaction.shiftId,
          status: transaction.status,
          paymentMethod: transaction.paymentMethod,
          paymentMethodName: transaction.paymentMethodName,
          splitCashAmount: transaction.splitCashAmount,
          paymentFeeAmount: transaction.paymentFeeAmount,
          originalPaymentMethod: transaction.originalPaymentMethod,
          qrisStatus: transaction.qrisStatus,
          qrisReference: transaction.qrisReference,
          qrisPhotoKey: transaction.qrisPhotoKey,
          cashReceived: transaction.cashReceived,
          changeAmount: transaction.changeAmount,
          total: transaction.total,
          paymentMethodChangeCount: transaction.paymentMethodChangeCount,
        },
        after: {
          invoiceNumber: updated.invoiceNumber,
          shiftId: transaction.shiftId,
          status: "COMPLETED",
          paymentMethod: updated.paymentMethod,
          paymentMethodName: updated.paymentMethodName,
          splitCashAmount: updated.splitCashAmount,
          paymentFeeAmount: updated.paymentFeeAmount,
          originalPaymentMethod,
          qrisStatus: updated.qrisStatus,
          qrisReference: updated.qrisReference,
          qrisPhotoKey: updated.qrisPhotoKey,
          cashReceived: updated.cashReceived,
          changeAmount: updated.changeAmount,
          total: updated.total,
          paymentMethodChangedAt: now.toISOString(),
          paymentMethodChangedById: staffId,
          paymentMethodChangeReason: reason,
          paymentMethodChangeCount: updated.paymentMethodChangeCount,
          shiftTotals: {
            totalSales: totals.totalSales,
            totalCashSales: totals.totalCashSales,
            totalQrisSales: totals.totalQrisSales,
            totalTransactions: totals.totalTransactions,
          },
        },
      },
      tx,
    );

    return {
      transaction: {
        id: updated.id,
        invoiceNumber: updated.invoiceNumber,
        paymentMethod: updated.paymentMethod,
        paymentMethodName: updated.paymentMethodName,
        total: updated.total,
        splitCashAmount: updated.splitCashAmount,
        cashReceived: updated.cashReceived,
        changeAmount: updated.changeAmount,
        qrisReference: updated.qrisReference,
        qrisPhotoKey: updated.qrisPhotoKey,
        qrisStatus: updated.qrisStatus,
        originalPaymentMethod: updated.originalPaymentMethod,
        paymentMethodChangedAt: now.toISOString(),
        paymentMethodChangeReason: updated.paymentMethodChangeReason,
        paymentMethodChangeCount: updated.paymentMethodChangeCount,
        paymentMethodChangedFrom: updated.paymentMethodChangedFrom,
      },
      totals: {
        totalSales: totals.totalSales,
        totalCashSales: totals.totalCashSales,
        totalQrisSales: totals.totalQrisSales,
        totalTransactions: totals.totalTransactions,
        totalItemsSold: totals.totalItemsSold,
      },
    };
  });
}
