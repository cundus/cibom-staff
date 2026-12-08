import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { paymentMethods, transactions } from "@/db/schema";
import { jakartaRange } from "@/lib/format";
import { transactionConditions, type ReportFilters } from "./shared";

export async function getPaymentMethodList() {
  const rows = await db
    .select({
      id: paymentMethods.id,
      code: paymentMethods.code,
      name: paymentMethods.name,
      kind: paymentMethods.kind,
      requireProofPhoto: paymentMethods.requireProofPhoto,
      requireReference: paymentMethods.requireReference,
      accountInfo: paymentMethods.accountInfo,
      feePercentBps: paymentMethods.feePercentBps,
      sortOrder: paymentMethods.sortOrder,
      isSystem: paymentMethods.isSystem,
      isActive: paymentMethods.isActive,
      createdAt: paymentMethods.createdAt,
      updatedAt: paymentMethods.updatedAt,
      transactionCount: sql<number>`(
        select count(*)
        from ${transactions}
        where ${transactions.paymentMethodId} = ${paymentMethods.id}
      )`.mapWith(Number),
    })
    .from(paymentMethods)
    .orderBy(asc(paymentMethods.sortOrder), asc(paymentMethods.name));

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export type PaymentMethodListItem = Awaited<
  ReturnType<typeof getPaymentMethodList>
>[number];

export async function getActivePaymentMethods() {
  return db
    .select({
      id: paymentMethods.id,
      code: paymentMethods.code,
      name: paymentMethods.name,
      kind: paymentMethods.kind,
      requireProofPhoto: paymentMethods.requireProofPhoto,
      requireReference: paymentMethods.requireReference,
      accountInfo: paymentMethods.accountInfo,
      feePercentBps: paymentMethods.feePercentBps,
      sortOrder: paymentMethods.sortOrder,
      isSystem: paymentMethods.isSystem,
    })
    .from(paymentMethods)
    .where(eq(paymentMethods.isActive, true))
    .orderBy(asc(paymentMethods.sortOrder), asc(paymentMethods.name));
}

export type ActivePaymentMethodOption = Awaited<
  ReturnType<typeof getActivePaymentMethods>
>[number];

/**
 * Ringkasan omzet, jumlah transaksi, dan total biaya admin (MDR) per metode
 * pembayaran untuk laporan *Pembayaran*.
 */
export async function getPaymentMethodBreakdown(filters: ReportFilters) {
  const { from, to } = jakartaRange(filters.fromKey, filters.toKey);
  const condition = transactionConditions({
    from,
    to,
    branchId: filters.branchId,
    staffId: filters.staffId,
    businessUnitId: filters.businessUnitId,
  });
  const methodKey = sql<string>`coalesce(${transactions.paymentMethodId}::text, 'legacy:' || ${transactions.paymentMethod}::text)`;
  const methodName = sql<string>`coalesce(max(${paymentMethods.name}), max(${transactions.paymentMethodName}), case when max(${transactions.paymentMethod}::text) = 'CASH' then 'Tunai' else 'QRIS' end)`;
  const methodKind = sql<"CASH" | "NON_CASH">`case when max(${transactions.paymentMethod}::text) = 'CASH' then 'CASH' else 'NON_CASH' end`;

  return db
    .select({
      key: methodKey,
      name: methodName,
      kind: methodKind,
      transactionCount: sql<number>`count(*)`.mapWith(Number),
      grossAmount: sql<number>`coalesce(sum(${transactions.total}), 0)`.mapWith(
        Number,
      ),
      feeAmount:
        sql<number>`coalesce(sum(${transactions.paymentFeeAmount}), 0)`.mapWith(
          Number,
        ),
    })
    .from(transactions)
    .leftJoin(
      paymentMethods,
      eq(paymentMethods.id, transactions.paymentMethodId),
    )
    .where(and(condition))
    .groupBy(methodKey)
    .orderBy(desc(sql`coalesce(sum(${transactions.total}), 0)`));
}
