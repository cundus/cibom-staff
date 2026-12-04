import type { Metadata } from "next";
import {
  getBranchOptions,
  getProductOptions,
  getStaffOptions,
} from "@/queries";
import { listAllocationsForAdmin } from "@/queries/allocations";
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

  const [allocations, branches, staff, products, restockRequests, openShifts] =
    await Promise.all([
      listAllocationsForAdmin({ date: today }),
      getBranchOptions(),
      getStaffOptions(),
      getProductOptions(),
      listPendingRestockRequests(),
      getOpenShiftOptionsForRestock(),
    ]);

  return (
    <AllocationsManager
      initialAllocations={allocations}
      initialRestockRequests={restockRequests}
      openShifts={openShifts}
      today={today}
      branches={branches}
      staff={staff}
      products={products}
    />
  );
}
