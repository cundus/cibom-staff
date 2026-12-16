import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  businessUnits,
  restockRequests,
  shifts,
  stockAllocationItems,
  stockAllocations,
  users,
} from "@/db/schema";
import type { RestockRequestItem } from "@/db/schema";
import { shiftHasActiveMember, shiftStaffNames } from "./shared";

/**
 * Antrian request restock PENDING untuk panel admin (H05). Item sudah berupa
 * snapshot JSONB sehingga tidak perlu join produk lagi.
 */
export async function listPendingRestockRequests() {
  const rows = await db
    .select({
      id: restockRequests.id,
      shiftId: restockRequests.shiftId,
      requestedById: restockRequests.requestedById,
      items: restockRequests.items,
      note: restockRequests.note,
      status: restockRequests.status,
      createdAt: restockRequests.createdAt,
      shiftOpenedAt: shifts.openedAt,
      staffName: users.name,
      branchName: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(restockRequests)
    .innerJoin(shifts, eq(shifts.id, restockRequests.shiftId))
    .innerJoin(users, eq(users.id, restockRequests.requestedById))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(
      and(eq(restockRequests.status, "PENDING"), eq(shifts.status, "OPEN")),
    )
    .orderBy(asc(restockRequests.createdAt));

  return rows.map((row) => ({
    ...row,
    items: row.items as RestockRequestItem[],
    createdAt: row.createdAt.toISOString(),
    shiftOpenedAt: row.shiftOpenedAt.toISOString(),
  }));
}

export type PendingRestockRequestRow = Awaited<
  ReturnType<typeof listPendingRestockRequests>
>[number];

/**
 * Kiriman restock PENDING untuk satu shift milik staff (banner konfirmasi di
 * POS). `unitHpp` sengaja tidak diambil agar tidak bocor ke role staff.
 */
export async function getPendingRestocksForShift(
  shiftId: string,
  staffId: string,
) {
  const [shift] = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(
      and(
        eq(shifts.id, shiftId),
        shiftHasActiveMember(staffId),
        eq(shifts.status, "OPEN"),
      ),
    )
    .limit(1);

  if (!shift) return [];

  const allocations = await db
    .select({
      id: stockAllocations.id,
      note: stockAllocations.note,
      createdAt: stockAllocations.createdAt,
    })
    .from(stockAllocations)
    .where(
      and(
        eq(stockAllocations.shiftId, shiftId),
        eq(stockAllocations.type, "RESTOCK"),
        eq(stockAllocations.status, "PENDING"),
      ),
    )
    .orderBy(asc(stockAllocations.createdAt));

  if (allocations.length === 0) return [];

  const itemRows = await db
    .select({
      allocationId: stockAllocationItems.allocationId,
      productId: stockAllocationItems.productId,
      productName: stockAllocationItems.productName,
      unitPrice: stockAllocationItems.unitPrice,
      allocatedQty: stockAllocationItems.allocatedQty,
    })
    .from(stockAllocationItems)
    .where(
      inArray(
        stockAllocationItems.allocationId,
        allocations.map((row) => row.id),
      ),
    )
    .orderBy(asc(stockAllocationItems.productName));

  const itemsByAllocation = new Map<
    string,
    (typeof itemRows)[number][]
  >();
  for (const item of itemRows) {
    const list = itemsByAllocation.get(item.allocationId) ?? [];
    list.push(item);
    itemsByAllocation.set(item.allocationId, list);
  }

  return allocations.map((allocation) => ({
    id: allocation.id,
    note: allocation.note,
    createdAt: allocation.createdAt.toISOString(),
    items: itemsByAllocation.get(allocation.id) ?? [],
  }));
}

export type PendingRestock = Awaited<
  ReturnType<typeof getPendingRestocksForShift>
>[number];

/** Shift OPEN yang bisa dipilih admin saat mengirim restock langsung. */
export async function getOpenShiftOptionsForRestock() {
  const rows = await db
    .select({
      id: shifts.id,
      openedAt: shifts.openedAt,
      staffName: shiftStaffNames,
      branchName: branches.name,
      businessUnitId: branches.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(businessUnits, eq(businessUnits.id, branches.businessUnitId))
    .where(eq(shifts.status, "OPEN"))
    .orderBy(asc(branches.name), asc(shiftStaffNames));

  return rows.map((row) => ({
    ...row,
    openedAt: row.openedAt.toISOString(),
  }));
}

export type OpenShiftRestockOption = Awaited<
  ReturnType<typeof getOpenShiftOptionsForRestock>
>[number];