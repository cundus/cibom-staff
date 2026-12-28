import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  rawMaterials,
  restockMaterialItems,
  shiftMembers,
  shifts,
  stockAllocationItems,
  stockAllocations,
  users,
} from "@/db/schema";
import { formatNumber } from "@/lib/format";
import { formatOutletQty } from "@/lib/inventory";
import type { PushPayload } from "@/lib/web-push";
import { summarizeItems } from "./admin-notifications";

/**
 * Isi notifikasi untuk staf penjualan yang sedang menjaga shift. `userIds`
 * menentukan perangkat mana yang dikabari; `null` bila tidak ada yang perlu
 * dikabarkan.
 */
export type StaffNotification = PushPayload & {
  userIds: string[];
};

const MAX_BODY = 300;

/** Kiriman restock admin ke shift yang masih berjalan. */
export async function restockSentNotification(
  allocationId: string,
  actorId?: string,
): Promise<StaffNotification | null> {
  const [allocation] = await db
    .select({
      id: stockAllocations.id,
      shiftId: shifts.id,
      shiftStaffId: shifts.staffId,
      note: stockAllocations.note,
      branchName: branches.name,
      senderName: users.name,
    })
    .from(stockAllocations)
    .innerJoin(shifts, eq(shifts.id, stockAllocations.shiftId))
    .innerJoin(branches, eq(branches.id, stockAllocations.branchId))
    .leftJoin(users, eq(users.id, stockAllocations.createdById))
    .where(
      and(
        eq(stockAllocations.id, allocationId),
        eq(stockAllocations.type, "RESTOCK"),
        eq(stockAllocations.status, "PENDING"),
        eq(shifts.status, "OPEN"),
      ),
    )
    .limit(1);
  if (!allocation) return null;

  const members = await db
    .select({
      staffId: shiftMembers.staffId,
      isActive: shiftMembers.isActive,
    })
    .from(shiftMembers)
    .where(eq(shiftMembers.shiftId, allocation.shiftId));

  const memberIds =
    members.length > 0
      ? members
          .filter((member) => member.isActive)
          .map((member) => member.staffId)
      : allocation.shiftStaffId
        ? [allocation.shiftStaffId]
        : [];
  const userIds = [
    ...new Set(memberIds.filter((userId) => userId !== actorId)),
  ];
  if (userIds.length === 0) return null;

  const [items, materials] = await Promise.all([
    db
      .select({
        productName: stockAllocationItems.productName,
        allocatedQty: stockAllocationItems.allocatedQty,
      })
      .from(stockAllocationItems)
      .where(eq(stockAllocationItems.allocationId, allocationId)),
    db
      .select({
        materialName: restockMaterialItems.materialName,
        sentQty: restockMaterialItems.sentQty,
        category: rawMaterials.category,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        conversionFactor: rawMaterials.conversionFactor,
      })
      .from(restockMaterialItems)
      .innerJoin(
        rawMaterials,
        eq(rawMaterials.id, restockMaterialItems.rawMaterialId),
      )
      .where(eq(restockMaterialItems.allocationId, allocationId)),
  ]);
  if (items.length === 0 && materials.length === 0) return null;

  const full = `${allocation.senderName ?? "Admin"} mengirim ${summarizeItems([
    ...items.map(
      (item) => `${item.productName} ${formatNumber(item.allocatedQty)}`,
    ),
    ...materials.map(
      (material) =>
        `${material.materialName} ${formatOutletQty(material.sentQty, material)}`,
    ),
  ])}${allocation.note ? `. Catatan: ${allocation.note}` : ""}`;
  const body = full.length > MAX_BODY ? `${full.slice(0, MAX_BODY - 1)}…` : full;

  return {
    title: `Restock dikirim: ${allocation.branchName}`,
    body,
    url: "/shift/pos",
    tag: `restock-sent-${allocationId}`,
    userIds,
  };
}
