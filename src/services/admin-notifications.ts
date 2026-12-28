import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  kitchenRequestItems,
  kitchenRequests,
  masterRequests,
  outletRequestItems,
  outletRequests,
  products,
  rawMaterials,
  restockRequests,
  shifts,
  stockAllocationItems,
  stockAllocations,
  users,
} from "@/db/schema";
import { formatDate, formatNumber } from "@/lib/format";
import { formatOutletQty, formatStockQty } from "@/lib/inventory";
import { NAV_BADGE_HREFS } from "@/lib/nav-badges";
import type { Permission } from "@/lib/permissions";
import type { PushPayload } from "@/lib/web-push";

/**
 * Isi notifikasi untuk owner/admin. Semuanya dibaca ulang dari database setelah
 * transaksi staf selesai, dan `null` bila tidak ada yang perlu ditindak.
 * `permissions` adalah syarat membuka halaman tujuannya.
 */
export type AdminNotification = PushPayload & {
  permissions: readonly Permission[];
};

const MAX_ITEMS = 3;
const MAX_BODY = 300;

/** Mis. `Cimol 20, Basreng 10, Tusuk 2 pak, +2 barang lain`. */
export function summarizeItems(items: string[]): string {
  const rest = items.length - MAX_ITEMS;
  return [
    ...items.slice(0, MAX_ITEMS),
    ...(rest > 0 ? [`+${rest} barang lain`] : []),
  ].join(", ");
}

function bodyText(
  who: string | null,
  text: string,
  note?: string | null,
): string {
  const full = `${who ?? "Staf"} ${text}${note ? `. Catatan: ${note}` : ""}`;
  return full.length > MAX_BODY ? `${full.slice(0, MAX_BODY - 1)}…` : full;
}

function listOutletItems(requestId: string) {
  return db
    .select({
      productName: products.name,
      material: {
        name: rawMaterials.name,
        category: rawMaterials.category,
        purchaseUnit: rawMaterials.purchaseUnit,
        usageUnit: rawMaterials.usageUnit,
        conversionFactor: rawMaterials.conversionFactor,
      },
      requestedQty: outletRequestItems.requestedQty,
      sentQty: outletRequestItems.sentQty,
      receivedQty: outletRequestItems.receivedQty,
    })
    .from(outletRequestItems)
    .leftJoin(products, eq(products.id, outletRequestItems.productId))
    .leftJoin(
      rawMaterials,
      eq(rawMaterials.id, outletRequestItems.rawMaterialId),
    )
    .where(eq(outletRequestItems.requestId, requestId));
}

type OutletItem = Awaited<ReturnType<typeof listOutletItems>>[number];

function outletItemName(item: OutletItem) {
  return item.material?.name ?? item.productName ?? "Barang";
}

function outletItemQty(item: OutletItem, qty: number) {
  return item.material
    ? formatOutletQty(qty, {
        ...item.material,
        conversionFactor: item.material.conversionFactor ?? 1,
      })
    : formatNumber(qty);
}

/** Permintaan barang yang diisi saat tutup shift. */
export async function outletRequestNotification(
  shiftId: string,
): Promise<AdminNotification | null> {
  const [request] = await db
    .select({
      id: outletRequests.id,
      neededDate: outletRequests.neededDate,
      note: outletRequests.note,
      branchName: branches.name,
      requestedBy: users.name,
    })
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .leftJoin(users, eq(users.id, outletRequests.requestedById))
    .where(
      and(
        eq(outletRequests.shiftId, shiftId),
        eq(outletRequests.status, "PENDING"),
      ),
    )
    .limit(1);
  if (!request) return null;
  const items = await listOutletItems(request.id);
  const date = formatDate(request.neededDate, {
    weekday: "long",
    year: undefined,
  });
  return {
    title: `Permintaan barang: ${request.branchName}`,
    body: bodyText(
      request.requestedBy,
      `minta untuk ${date}: ${summarizeItems(
        items.map(
          (item) =>
            `${outletItemName(item)} ${outletItemQty(item, item.requestedQty)}`,
        ),
      )}`,
      request.note,
    ),
    url: NAV_BADGE_HREFS.outletRequests,
    tag: `outlet-${request.id}`,
    permissions: ["inventory:manage"],
  };
}

/** Permintaan restock saat jualan masih berjalan. */
export async function restockRequestNotification(
  id: string,
): Promise<AdminNotification | null> {
  const [request] = await db
    .select({
      items: restockRequests.items,
      materials: restockRequests.materials,
      note: restockRequests.note,
      branchName: branches.name,
      requestedBy: users.name,
    })
    .from(restockRequests)
    .innerJoin(shifts, eq(shifts.id, restockRequests.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, restockRequests.requestedById))
    .where(
      and(eq(restockRequests.id, id), eq(restockRequests.status, "PENDING")),
    )
    .limit(1);
  if (!request) return null;
  return {
    title: `Minta restock: ${request.branchName}`,
    body: bodyText(
      request.requestedBy,
      `minta sekarang: ${summarizeItems([
        ...request.items.map(
          (item) => `${item.productName} ${formatNumber(item.requestedQty)}`,
        ),
        ...request.materials.map(
          (material) =>
            `${material.materialName} ${formatOutletQty(material.requestedQty, material)}`,
        ),
      ])}`,
      request.note,
    ),
    url: NAV_BADGE_HREFS.allocations,
    tag: `restock-${id}`,
    permissions: ["approvals:manage"],
  };
}

/** Permintaan dapur ke gudang. */
export async function kitchenRequestNotification(
  id: string,
): Promise<AdminNotification | null> {
  const [request] = await db
    .select({ note: kitchenRequests.note, requestedBy: users.name })
    .from(kitchenRequests)
    .leftJoin(users, eq(users.id, kitchenRequests.requestedById))
    .where(
      and(eq(kitchenRequests.id, id), eq(kitchenRequests.status, "PENDING")),
    )
    .limit(1);
  if (!request) return null;
  const items = await db
    .select({
      name: rawMaterials.name,
      purchaseUnit: rawMaterials.purchaseUnit,
      usageUnit: rawMaterials.usageUnit,
      conversionFactor: rawMaterials.conversionFactor,
      requestedQty: kitchenRequestItems.requestedQty,
    })
    .from(kitchenRequestItems)
    .innerJoin(
      rawMaterials,
      eq(rawMaterials.id, kitchenRequestItems.rawMaterialId),
    )
    .where(eq(kitchenRequestItems.requestId, id));
  return {
    title: "Permintaan barang: Dapur",
    body: bodyText(
      request.requestedBy,
      `minta dari gudang: ${summarizeItems(
        items.map(
          (item) =>
            `${item.name} ${formatStockQty(item.requestedQty, item.conversionFactor, item.usageUnit, item.purchaseUnit)}`,
        ),
      )}`,
      request.note,
    ),
    url: NAV_BADGE_HREFS.kitchenRequests,
    tag: `kitchen-${id}`,
    permissions: ["inventory:manage"],
  };
}

/** Pengajuan produk atau cabang baru. */
export async function masterRequestNotification(
  id: string,
): Promise<AdminNotification | null> {
  const [request] = await db
    .select({
      type: masterRequests.type,
      payload: masterRequests.payload,
      requestedBy: users.name,
    })
    .from(masterRequests)
    .leftJoin(users, eq(users.id, masterRequests.requestedById))
    .where(and(eq(masterRequests.id, id), eq(masterRequests.status, "PENDING")))
    .limit(1);
  if (!request) return null;
  const kind = request.type === "PRODUCT" ? "produk" : "cabang";
  return {
    title: `Pengajuan ${kind} baru`,
    body: bodyText(
      request.requestedBy,
      `mengajukan ${kind}: ${request.payload.name}`,
      request.payload.note,
    ),
    url: NAV_BADGE_HREFS.masterRequests,
    tag: `master-${id}`,
    permissions: ["approvals:manage", "master:manage"],
  };
}

/** Barang pendukung yang diterima tidak sama dengan kiriman gudang. */
export async function deliveryDiscrepancyNotification(
  requestId: string,
): Promise<AdminNotification | null> {
  const [request] = await db
    .select({
      note: outletRequests.receiveNote,
      branchName: branches.name,
      receivedBy: users.name,
    })
    .from(outletRequests)
    .innerJoin(branches, eq(branches.id, outletRequests.branchId))
    .leftJoin(users, eq(users.id, outletRequests.receivedById))
    .where(
      and(
        eq(outletRequests.id, requestId),
        eq(outletRequests.status, "DISCREPANCY"),
      ),
    )
    .limit(1);
  if (!request) return null;
  const items = (await listOutletItems(requestId)).filter(
    (item) => item.receivedQty !== null && item.receivedQty !== item.sentQty,
  );
  return {
    title: `Barang tidak sesuai: ${request.branchName}`,
    body: bodyText(
      request.receivedBy,
      `melaporkan ${summarizeItems(
        items.map(
          (item) =>
            `${outletItemName(item)} dikirim ${outletItemQty(item, item.sentQty ?? 0)} diterima ${outletItemQty(item, item.receivedQty ?? 0)}`,
        ),
      )}`,
      request.note,
    ),
    url: NAV_BADGE_HREFS.outletRequests,
    tag: `selisih-${requestId}`,
    permissions: ["inventory:manage"],
  };
}

/** Dagangan (paket buka shift atau restock) yang diterima tidak sesuai. */
export async function allocationDiscrepancyNotification(
  allocationId: string,
): Promise<AdminNotification | null> {
  const [allocation] = await db
    .select({ branchName: branches.name, receivedBy: users.name })
    .from(stockAllocations)
    .innerJoin(branches, eq(branches.id, stockAllocations.branchId))
    .leftJoin(users, eq(users.id, stockAllocations.receivedById))
    .where(
      and(
        eq(stockAllocations.id, allocationId),
        eq(stockAllocations.status, "DISCREPANCY"),
      ),
    )
    .limit(1);
  if (!allocation) return null;
  const items = await db
    .select({
      name: stockAllocationItems.productName,
      allocatedQty: stockAllocationItems.allocatedQty,
      reportedQty: stockAllocationItems.reportedQty,
    })
    .from(stockAllocationItems)
    .where(
      and(
        eq(stockAllocationItems.allocationId, allocationId),
        isNotNull(stockAllocationItems.reportedQty),
      ),
    );
  return {
    title: `Dagangan tidak sesuai: ${allocation.branchName}`,
    body: bodyText(
      allocation.receivedBy,
      `melaporkan ${summarizeItems(
        items
          .filter((item) => item.reportedQty !== item.allocatedQty)
          .map(
            (item) =>
              `${item.name} dikirim ${formatNumber(item.allocatedQty)} diterima ${formatNumber(item.reportedQty)}`,
          ),
      )}`,
    ),
    url: NAV_BADGE_HREFS.allocations,
    tag: `selisih-${allocationId}`,
    permissions: ["approvals:manage"],
  };
}

/** Semua selisih yang dilaporkan saat buka shift: dagangan dan pendukung. */
export function openShiftDiscrepancyNotifications(
  allocationId: string | null | undefined,
  deliveryIds: string[],
): Promise<(AdminNotification | null)[]> {
  return Promise.all([
    ...(allocationId ? [allocationDiscrepancyNotification(allocationId)] : []),
    ...deliveryIds.map(deliveryDiscrepancyNotification),
  ]);
}
