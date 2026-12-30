import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { scheduleDateKey } from "@/lib/schedule";
import {
  getActiveShiftId,
  getAvailableAllocationsForStaff,
  getStaffSchedule,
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
    schedule,
  ] = await Promise.all([
    getCachedBranchOptions(),
    getCachedProductOptions(),
    getAvailableAllocationsForStaff(user.id, today),
    getWaitingHandover(user.id),
    listActiveHandovers(),
    getCachedBusinessUnits(),
    listIncomingOutletDeliveries(),
    listRunningShiftsForStaff(user.id),
    getStaffSchedule(user.id, scheduleDateKey()),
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
      schedule={
        schedule?.branchId
          ? {
              staffId: user.id,
              branchId: schedule.branchId,
              isTraining: schedule.isTraining,
            }
          : null
      }
      canManageMaster={hasPermission(
        user.role,
        "master:manage",
        user.permissions,
      )}
    />
  );
}
