import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import {
  getActiveShiftId,
  getAvailableAllocationsForStaff,
  getWaitingHandover,
  listActiveHandovers,
  listRunningShiftsForStaff,
} from "@/queries";
import {
  getCachedBranchOptions,
  getCachedBusinessUnits,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { listIncomingOutletDeliveries } from "@/queries/outlet-requests";
import { OpenShiftForm } from "./open-shift-form";

export const metadata: Metadata = {
  title: "Buka shift",
};

export default async function OpenShiftPage() {
  const user = await requirePermission("shift:operate");
  const activeShiftId = await getActiveShiftId(user.id);
  if (activeShiftId) redirect("/shift/pos");

  const today = jakartaDateKey();
  const [
    branches,
    products,
    allocations,
    handover,
    activeHandovers,
    businessUnits,
    deliveries,
    runningShifts,
  ] = await Promise.all([
    getCachedBranchOptions(),
    getCachedProductOptions(),
    getAvailableAllocationsForStaff(user.id, today),
    getWaitingHandover(user.id),
    listActiveHandovers(),
    getCachedBusinessUnits(),
    listIncomingOutletDeliveries(),
    listRunningShiftsForStaff(user.id),
  ]);

  return (
    <OpenShiftForm
      branches={branches}
      products={products}
      allocations={allocations}
      handover={handover}
      activeHandovers={activeHandovers}
      userId={user.id}
      businessUnits={businessUnits}
      deliveries={deliveries}
      runningShifts={runningShifts}
      canManageMaster={hasPermission(
        user.role,
        "master:manage",
        user.permissions,
      )}
    />
  );
}
