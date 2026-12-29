import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listHandoversForKitchen } from "@/queries/handovers";
import {
  getCachedBranchOptions,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { getKitchenStockSummary } from "@/queries/production-batches";
import { getJoinableStaffOptions } from "@/queries/users";
import { HandoverBoard } from "./handover-board";

export const metadata: Metadata = {
  title: "Serah terima dagangan",
};

export default async function HandoverPage() {
  const user = await requirePermission("handover:manage");
  const [handovers, branches, products, recipients, kitchenStock] =
    await Promise.all([
      listHandoversForKitchen(),
      getCachedBranchOptions(),
      getCachedProductOptions(),
      getJoinableStaffOptions(),
      getKitchenStockSummary(),
    ]);

  return (
    <HandoverBoard
      handovers={handovers}
      branches={branches}
      products={products}
      recipients={recipients}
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
