import { NextResponse } from "next/server";
import { and, eq, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  shiftStock,
  shifts,
  transactionItems,
  transactions,
} from "@/db/schema";
import {
  apiError,
  databaseError,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { fieldErrorsFrom, isUuid, transactionSchema } from "@/lib/validation";

class SaleError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya staff yang dapat membuat transaksi.", 403);
  }

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) {
    return apiError("Shift tidak ditemukan.", 404);
  }
  const parsed = transactionSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa kembali transaksi.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  const quantities = new Map<string, number>();
  for (const item of parsed.data.items) {
    quantities.set(
      item.shiftStockId,
      (quantities.get(item.shiftStockId) ?? 0) + item.quantity,
    );
  }

  try {
    const result = await db.transaction(async (tx) => {
      const [shift] = await tx
        .select({
          id: shifts.id,
          branchId: shifts.branchId,
          status: shifts.status,
        })
        .from(shifts)
        .where(
          and(
            eq(shifts.id, shiftId),
            eq(shifts.staffId, user.id),
            eq(shifts.status, "OPEN"),
          ),
        )
        .for("update")
        .limit(1);

      if (!shift) {
        throw new SaleError(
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
        throw new SaleError(
          "Ada produk yang tidak termasuk dalam shift ini. Muat ulang halaman.",
        );
      }

      const lines = stockRows.map((row) => {
        const quantity = quantities.get(row.id) ?? 0;
        const remaining = row.openingStock - row.soldQty;
        if (quantity < 1) {
          throw new SaleError("Jumlah produk tidak valid.");
        }
        if (quantity > remaining) {
          throw new SaleError(
            `Stok ${row.productName} tinggal ${remaining}. Kurangi jumlahnya dulu.`,
            409,
          );
        }
        return {
          row,
          quantity,
          subtotal: row.unitPrice * quantity,
        };
      });

      const total = lines.reduce((sum, line) => sum + line.subtotal, 0);
      if (total <= 0) throw new SaleError("Total transaksi tidak valid.");

      const paymentMethod = parsed.data.paymentMethod;
      const cashReceived =
        paymentMethod === "CASH" ? parsed.data.cashReceived : total;
      const changeAmount = cashReceived - total;

      if (paymentMethod === "CASH" && cashReceived < total) {
        throw new SaleError(
          "Uang tunai yang diterima belum cukup untuk membayar total.",
        );
      }

      const invoiceNumber = `CBM-${jakartaDateKey().replaceAll("-", "")}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      const [transaction] = await tx
        .insert(transactions)
        .values({
          shiftId,
          staffId: user.id,
          branchId: shift.branchId,
          invoiceNumber,
          paymentMethod,
          total,
          cashReceived,
          changeAmount,
          note: parsed.data.note || null,
        })
        .returning({
          id: transactions.id,
          invoiceNumber: transactions.invoiceNumber,
          total: transactions.total,
          paymentMethod: transactions.paymentMethod,
          cashReceived: transactions.cashReceived,
          changeAmount: transactions.changeAmount,
          createdAt: transactions.createdAt,
        });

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
          .set({
            soldQty: sql`${shiftStock.soldQty} + ${line.quantity}`,
          })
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
          throw new SaleError(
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

    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof SaleError) {
      return apiError(error.message, error.status);
    }
    return databaseError(error);
  }
}
