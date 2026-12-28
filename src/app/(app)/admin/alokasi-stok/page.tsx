import type { Metadata } from "next";
import { listAllocationsForAdmin } from "@/queries/allocations";
import {
  getCachedBranchOptions,
  getCachedProductOptions,
  getCachedStaffOptions,
} from "@/queries/master-cache";
import { listOutletMaterials } from "@/queries/outlet-requests";
import { getKitchenStockSummary } from "@/queries/production-batches";
import {
  getOpenShiftOptionsForRestock,
  listPendingRestockRequests,
} from "@/queries/restock";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { AllocationsManager } from "./allocations-manager";

export const metadata: Metadata = {
  title: "Alokasi stok",
};

export default async function AllocationStockPage() {
  await requirePermission("approvals:manage");
  const today = jakartaDateKey();

  const [
    allocations,
    branches,
    staff,
    products,
    restockRequests,
    openShifts,
    kitchenStock,
    materials,
  ] = await Promise.all([
      listAllocationsForAdmin({ date: today }),
      getCachedBranchOptions(),
      getCachedStaffOptions(),
      getCachedProductOptions(),
      listPendingRestockRequests(),
      getOpenShiftOptionsForRestock(),
      getKitchenStockSummary(),
      listOutletMaterials(),
    ]);

  const kitchenStockMap = Object.fromEntries(
    kitchenStock.map((row) => [
      row.productId,
      {
        qtyRemaining: row.totalQty,
        oldestBatchDate: row.oldestProductionDate,
      },
    ]),
  );

  return (
    <AllocationsManager
      initialAllocations={allocations}
      initialRestockRequests={restockRequests}
      openShifts={openShifts}
      today={today}
      branches={branches}
      staff={staff}
      products={products}
      materials={materials}
      kitchenStockMap={kitchenStockMap}
    />
  );
}
