import { and, eq, inArray, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { shiftStock, transactionItems, transactions } from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import type { transactionSchema } from "@/lib/validation";
import { lockOpenShift } from "@/queries/shifts";
import { isUniqueViolation, ServiceError } from "./errors";

type SaleInput = z.infer<typeof transactionSchema>;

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
              note: input.note || null,
            })
            .returning({
              id: transactions.id,
              invoiceNumber: transactions.invoiceNumber,
              total: transactions.total,
              paymentMethod: transactions.paymentMethod,
              cashReceived: transactions.cashReceived,
              changeAmount: transactions.changeAmount,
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
    };
  });
}
