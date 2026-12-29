import { and, desc, eq, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  branches,
  shifts,
  stockAllocationItems,
  stockAllocations,
  stockHandovers,
  users,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";

/**
 * Serah terima yang menunggu dapur: ditulis staff dan belum disetujui, untuk
 * hari ini atau yang shift-nya sudah terlanjur dibuka.
 */
export function handoverNeedsKitchen(): SQL {
  return sql`(${stockHandovers.status} = 'PENDING' and ${stockHandovers.writtenByRecipient} and (${stockHandovers.allocationId} is not null or ${stockHandovers.handoverDate} = ${jakartaDateKey()}))`;
}

/** Tanpa harga dan HPP: dibaca staff produksi dan staff penjualan. */
async function listHandovers(where: SQL | undefined) {
  const recipient = alias(users, "handover_recipient");
  const writer = alias(users, "handover_writer");
  const confirmer = alias(users, "handover_confirmer");
  const rows = await db
    .select({
      id: stockHandovers.id,
      handoverDate: stockHandovers.handoverDate,
      branchId: stockHandovers.branchId,
      branchName: branches.name,
      recipientId: stockHandovers.recipientId,
      recipientName: recipient.name,
      items: stockHandovers.items,
      note: stockHandovers.note,
      status: stockHandovers.status,
      version: stockHandovers.version,
      writtenById: stockHandovers.writtenById,
      writtenByName: writer.name,
      writtenByRecipient: stockHandovers.writtenByRecipient,
      confirmedByName: confirmer.name,
      disputeNote: stockHandovers.disputeNote,
      allocationId: stockHandovers.allocationId,
      allocationStatus: stockAllocations.status,
      shiftId: stockAllocations.shiftId,
      shiftStatus: shifts.status,
      updatedAt: stockHandovers.updatedAt,
    })
    .from(stockHandovers)
    .innerJoin(branches, eq(branches.id, stockHandovers.branchId))
    .innerJoin(recipient, eq(recipient.id, stockHandovers.recipientId))
    .leftJoin(writer, eq(writer.id, stockHandovers.writtenById))
    .leftJoin(confirmer, eq(confirmer.id, stockHandovers.confirmedById))
    .leftJoin(
      stockAllocations,
      eq(stockAllocations.id, stockHandovers.allocationId),
    )
    .leftJoin(shifts, eq(shifts.id, stockAllocations.shiftId))
    .where(where)
    .orderBy(desc(stockHandovers.createdAt))
    .limit(100);

  // Setelah menjadi paket, angka yang berlaku termasuk koreksi admin.
  const allocationIds = rows.flatMap((row) => row.allocationId ?? []);
  const packaged =
    allocationIds.length === 0
      ? []
      : await db
          .select({
            allocationId: stockAllocationItems.allocationId,
            productId: stockAllocationItems.productId,
            productName: stockAllocationItems.productName,
            qty: sql<number>`coalesce(${stockAllocationItems.approvedQty}, ${stockAllocationItems.allocatedQty})`.mapWith(
              Number,
            ),
          })
          .from(stockAllocationItems)
          .where(inArray(stockAllocationItems.allocationId, allocationIds))
          .orderBy(stockAllocationItems.productName);

  return rows.map((row) => {
    const items = packaged
      .filter((item) => item.allocationId === row.allocationId && item.qty > 0)
      .map(({ productId, productName, qty }) => ({ productId, productName, qty }));
    return {
      ...row,
      items: items.length > 0 ? items : row.items,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

export type HandoverRow = Awaited<ReturnType<typeof listHandovers>>[number];

/** Halaman dapur: semua hari ini, ditambah yang lama tetapi belum beres. */
export function listHandoversForKitchen() {
  return listHandovers(
    or(
      eq(stockHandovers.handoverDate, jakartaDateKey()),
      handoverNeedsKitchen(),
      and(
        eq(stockHandovers.status, "CONFIRMED"),
        eq(stockAllocations.status, "PENDING"),
      ),
    ),
  );
}

/** Catatan hari ini milik staff yang belum disetujui dan belum dipakai. */
export async function getWaitingHandover(staffId: string) {
  const [handover] = await listHandovers(
    and(
      eq(stockHandovers.recipientId, staffId),
      eq(stockHandovers.handoverDate, jakartaDateKey()),
      eq(stockHandovers.status, "PENDING"),
      isNull(stockHandovers.allocationId),
    ),
  );
  return handover ?? null;
}

export async function getHandover(id: string) {
  const [handover] = await listHandovers(eq(stockHandovers.id, id));
  return handover ?? null;
}
