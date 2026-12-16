import { and, asc, eq, gt, sql } from "drizzle-orm";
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
 * Uang masuk, jumlah transaksi, dan total biaya admin (MDR) per metode
 * pembayaran untuk laporan *Pembayaran*. Transaksi campur dihitung sekali pada
 * metode non-tunainya; bagian tunainya pindah ke baris Tunai (`splitCount`
 * menyebut berapa transaksi campur yang ikut menyumbang). Jumlah
 * `grossAmount` semua baris selalu sama dengan omzet.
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

  // Transaksi lama tanpa id metode, atau yang jenisnya sudah dikoreksi staff
  // tanpa mengganti id (mis. Tunai → QRIS), dihitung ke metode bawaan sistem.
  const kindMatches = sql`(${paymentMethods.kind} = 'CASH') = (${transactions.paymentMethod} = 'CASH')`;
  const methodKey = sql<string>`coalesce(
    ${paymentMethods.id}::text,
    (select pm.id::text from payment_methods pm where pm.code = ${transactions.paymentMethod}::text),
    'legacy:' || ${transactions.paymentMethod}::text
  )`;
  const methodKind = sql<"CASH" | "NON_CASH">`case when ${transactions.paymentMethod} = 'CASH' then 'CASH' else 'NON_CASH' end`;

  const [rows, [split], masters] = await Promise.all([
    db
      .select({
        key: methodKey,
        kind: methodKind,
        transactionCount: sql<number>`count(*)`.mapWith(Number),
        grossAmount:
          sql<number>`coalesce(sum(${transactions.total} - ${transactions.splitCashAmount}), 0)`.mapWith(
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
        and(eq(paymentMethods.id, transactions.paymentMethodId), kindMatches),
      )
      .where(condition)
      .groupBy(sql`1`, sql`2`),
    db
      .select({
        count: sql<number>`count(*)`.mapWith(Number),
        amount:
          sql<number>`coalesce(sum(${transactions.splitCashAmount}), 0)`.mapWith(
            Number,
          ),
      })
      .from(transactions)
      .where(and(condition, gt(transactions.splitCashAmount, 0))),
    db
      .select({
        id: paymentMethods.id,
        code: paymentMethods.code,
        name: paymentMethods.name,
      })
      .from(paymentMethods),
  ]);

  const names = new Map(masters.map((method) => [method.id, method.name]));
  const breakdown = rows.map((row) => ({
    ...row,
    name: names.get(row.key) ?? (row.kind === "CASH" ? "Tunai" : "QRIS"),
    splitCount: 0,
  }));

  if (split.count > 0) {
    const systemCash = masters.find((method) => method.code === "CASH");
    const cashKey = systemCash?.id ?? "legacy:CASH";
    let cashRow = breakdown.find((row) => row.key === cashKey);
    if (!cashRow) {
      cashRow = {
        key: cashKey,
        kind: "CASH",
        name: systemCash?.name ?? "Tunai",
        transactionCount: 0,
        grossAmount: 0,
        feeAmount: 0,
        splitCount: 0,
      };
      breakdown.push(cashRow);
    }
    cashRow.grossAmount += split.amount;
    cashRow.splitCount = split.count;
  }

  return breakdown.sort((a, b) => b.grossAmount - a.grossAmount);
}
