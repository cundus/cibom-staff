import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { scheduleDateKey } from "@/lib/schedule";
import { listHandoversForKitchen } from "@/queries/handovers";
import {
  getCachedBranchOptions,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { listRequestedProducts } from "@/queries/outlet-requests";
import { getKitchenStockSummary } from "@/queries/production-batches";
import { listScheduleForDate } from "@/queries/schedules";
import { getJoinableStaffOptions } from "@/queries/users";
import { HandoverBoard } from "./handover-board";

export const metadata: Metadata = {
  title: "Serah terima dagangan",
};

export default async function HandoverPage() {
  const user = await requirePermission("handover:manage");
  const [
    handovers,
    requests,
    branches,
    products,
    recipients,
    kitchenStock,
    schedule,
  ] = await Promise.all([
      listHandoversForKitchen(),
      listRequestedProducts(),
      getCachedBranchOptions(),
      getCachedProductOptions(),
      getJoinableStaffOptions(),
      getKitchenStockSummary(),
      listScheduleForDate(scheduleDateKey()),
    ]);

  return (
    <HandoverBoard
      handovers={handovers}
      requests={requests}
      today={jakartaDateKey()}
      branches={branches}
      products={products}
      recipients={recipients}
      schedules={schedule.flatMap(({ staffId, branchId, isTraining }) =>
        staffId && branchId ? [{ staffId, branchId, isTraining }] : [],
      )}
      kitchenStock={Object.fromEntries(
        kitchenStock.map((row) => [
          row.productId,
          {
            qtyRemaining: row.totalQty,
            oldestBatchDate: row.oldestProductionDate,
          },
        ]),
      )}
      userId={user.id}
      canApproveForStaff={hasPermission(
        user.role,
        "approvals:manage",
        user.permissions,
      )}
    />
  );
}
