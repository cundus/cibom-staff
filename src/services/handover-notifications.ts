import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { stockAllocations, stockHandovers, users } from "@/db/schema";
import { formatNumber } from "@/lib/format";
import { NAV_BADGE_HREFS } from "@/lib/nav-badges";
import { hasPermission } from "@/lib/permissions";
import {
  getHandover,
  type HandoverRow,
} from "@/queries/handovers";
import { getRolePermissionMap } from "@/queries/role-permissions";
import { summarizeItems, type AdminNotification } from "./admin-notifications";
import type { StaffNotification } from "./staff-notifications";

const MAX_BODY = 300;

function describe(handover: HandoverRow) {
  return summarizeItems(
    handover.items.map(
      (item) => `${item.productName} ${formatNumber(item.qty)}`,
    ),
  );
}

const clip = (text: string) =>
  text.length > MAX_BODY ? `${text.slice(0, MAX_BODY - 1)}…` : text;

async function listKitchenUserIds(exceptId: string) {
  const map = await getRolePermissionMap();
  if (!hasPermission("STAFF_PRODUKSI", "handover:manage", map.STAFF_PRODUKSI)) {
    return [];
  }
  const rows = await db
    .select({ id: users.id })
    .from(users)
    .where(
      and(eq(users.role, "STAFF_PRODUKSI"), eq(users.isActive, true)),
    );
  return rows.map((row) => row.id).filter((id) => id !== exceptId);
}

/** Angka baru ditulis atau diubah: kabari pihak yang harus menyetujui. */
export async function handoverWrittenNotification(
  id: string,
): Promise<StaffNotification | null> {
  const handover = await getHandover(id);
  if (!handover || handover.status !== "PENDING" || handover.allocationId) {
    return null;
  }
  const who = handover.writtenByName ?? "Dapur";
  const tag = `handover-${id}`;
  if (!handover.writtenByRecipient) {
    return {
      title: `Cek barang: ${handover.branchName}`,
      body: clip(`${who} mencatat ${describe(handover)}. Tekan Jumlah sesuai bila cocok.`),
      url: "/shift/open",
      tag,
      userIds: [handover.recipientId],
    };
  }
  const userIds = await listKitchenUserIds(handover.recipientId);
  if (userIds.length === 0) return null;
  return {
    title: `Cek serah terima: ${handover.branchName}`,
    body: clip(`${who} membawa ${describe(handover)}. Tekan Jumlah sesuai bila cocok.`),
    url: NAV_BADGE_HREFS.handovers,
    tag,
    userIds,
  };
}

/** Dapur/admin menyetujui: staff bisa langsung membuka shift. */
export async function handoverConfirmedNotification(
  id: string,
  actorId: string,
): Promise<StaffNotification | null> {
  const handover = await getHandover(id);
  if (
    !handover ||
    handover.status !== "CONFIRMED" ||
    handover.shiftId ||
    handover.recipientId === actorId
  ) {
    return null;
  }
  return {
    title: `Jumlah sesuai: ${handover.branchName}`,
    body: clip(`${handover.confirmedByName ?? "Dapur"} menyetujui ${describe(handover)}. Shift bisa dibuka.`),
    url: "/shift/open",
    tag: `handover-${id}`,
    userIds: [handover.recipientId],
  };
}

/** Kabar untuk shift yang baru dibuka dengan barang yang belum dicek dapur. */
export async function shiftUncheckedNotification(shiftId: string) {
  const [row] = await db
    .select({ id: stockHandovers.id })
    .from(stockHandovers)
    .innerJoin(
      stockAllocations,
      eq(stockAllocations.id, stockHandovers.allocationId),
    )
    .where(
      and(
        eq(stockAllocations.shiftId, shiftId),
        eq(stockHandovers.status, "PENDING"),
      ),
    )
    .limit(1);
  return row ? handoverUncheckedNotification(row.id) : null;
}

/** Shift dibuka sebelum dicek dapur, atau dapur melaporkan jumlah beda. */
export async function handoverUncheckedNotification(
  id: string,
): Promise<AdminNotification | null> {
  const handover = await getHandover(id);
  if (!handover || handover.status !== "PENDING" || !handover.allocationId) {
    return null;
  }
  return {
    title: handover.disputeNote
      ? `Jumlah barang beda: ${handover.branchName}`
      : `Belum dicek dapur: ${handover.branchName}`,
    body: clip(
      handover.disputeNote
        ? `Kata dapur: ${handover.disputeNote}. Catatan ${handover.recipientName}: ${describe(handover)}`
        : handover.allocationType === "RESTOCK"
          ? `${handover.recipientName} menambah barang di luar paket: ${describe(handover)}`
          : `${handover.recipientName} membuka shift membawa ${describe(handover)}`,
    ),
    url: NAV_BADGE_HREFS.handovers,
    tag: `handover-${id}`,
    permissions: ["handover:manage"],
  };
}
