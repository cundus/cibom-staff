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
import { addDays } from "@/lib/report-filters";

/** Barang sering disiapkan malam sebelumnya, jadi catatan kemarin berlaku. */
const oldestWaitingDate = () => addDays(jakartaDateKey(), -1);

/** Belum dipakai buka shift: menunggu persetujuan, atau sudah terkunci. */
export function activeHandover(): SQL {
  return sql`((${stockHandovers.status} = 'PENDING' and ${stockHandovers.allocationId} is null and ${stockHandovers.handoverDate} >= ${oldestWaitingDate()})
    or (${stockHandovers.status} = 'CONFIRMED' and exists (
      select 1 from stock_allocations ready_package
      where ready_package.id = ${stockHandovers.allocationId} and ready_package.status = 'PENDING'
    )))`;
}

/**
 * Serah terima yang menunggu dapur: ditulis staff dan belum disetujui, untuk
 * sejak kemarin atau yang shift-nya masih berjalan. Setelah shift ditutup catatannya
 * lepas dari antrean agar tidak menumpuk (tandanya tetap ada di laporan shift),
 * kecuali dapur melaporkan jumlah beda yang masih bisa dikoreksi admin.
 */
export function handoverNeedsKitchen(): SQL<boolean> {
  return sql<boolean>`(${stockHandovers.status} = 'PENDING' and ${stockHandovers.writtenByRecipient} and case
    when ${stockHandovers.allocationId} is null then ${stockHandovers.handoverDate} >= ${oldestWaitingDate()}
    else exists (
      select 1 from stock_allocations used_package
      join shifts used_shift on used_shift.id = used_package.shift_id
      where used_package.id = ${stockHandovers.allocationId}
        and (used_shift.status = 'OPEN' or (used_shift.status = 'CLOSED' and ${stockHandovers.disputeNote} is not null))
    )
  end)`;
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
      needsKitchen: handoverNeedsKitchen().mapWith(Boolean),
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

/** Halaman dapur: semua hari ini, ditambah yang lama tetapi belum dipakai. */
export function listHandoversForKitchen() {
  return listHandovers(
    or(
      eq(stockHandovers.handoverDate, jakartaDateKey()),
      handoverNeedsKitchen(),
      activeHandover(),
    ),
  );
}

/** Catatan milik staff yang belum disetujui dan belum dipakai. */
export async function getWaitingHandover(staffId: string) {
  const [handover] = await listHandovers(
    and(
      eq(stockHandovers.recipientId, staffId),
      activeHandover(),
      eq(stockHandovers.status, "PENDING"),
      isNull(stockHandovers.allocationId),
    ),
  );
  return handover ?? null;
}

/**
 * Catatan yang belum dipakai milik siapa pun, agar staff tahu barang cabangnya
 * sudah dicatat orang lain dan bisa memilih menggantinya.
 */
export function listActiveHandovers() {
  return db
    .select({
      id: stockHandovers.id,
      branchId: stockHandovers.branchId,
      branchName: branches.name,
      recipientId: stockHandovers.recipientId,
      recipientName: users.name,
    })
    .from(stockHandovers)
    .innerJoin(branches, eq(branches.id, stockHandovers.branchId))
    .innerJoin(users, eq(users.id, stockHandovers.recipientId))
    .where(activeHandover());
}

export type ActiveHandover = Awaited<
  ReturnType<typeof listActiveHandovers>
>[number];

export async function getHandover(id: string) {
  const [handover] = await listHandovers(eq(stockHandovers.id, id));
  return handover ?? null;
}
