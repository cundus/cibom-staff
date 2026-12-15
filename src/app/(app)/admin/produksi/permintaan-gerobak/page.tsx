import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { getBranchOptions, getProductOptions } from "@/queries";
import {
  listOutletMaterials,
  listOutletRequests,
  listPendingBranchAllocations,
} from "@/queries/outlet-requests";
import { getKitchenStockSummary } from "@/queries/production-batches";
import { OutletRequestBoard } from "./outlet-request-board";

export const metadata: Metadata = {
  title: "Permintaan gerobak",
};

export default async function OutletRequestPage() {
  const user = await requirePermission("inventory:manage");
  const today = jakartaDateKey();
  const [requests, branches, products, materials, productStock, allocations] =
    await Promise.all([
      listOutletRequests(),
      getBranchOptions(),
      getProductOptions(),
      listOutletMaterials(),
      getKitchenStockSummary(),
      listPendingBranchAllocations(today),
    ]);

  return (
    <OutletRequestBoard
      requests={requests}
      branches={branches}
      products={products}
      materials={materials}
      productStock={Object.fromEntries(
        productStock.map((row) => [row.productId, row.totalQty]),
      )}
      pendingAllocations={allocations}
      today={today}
      canSend={hasPermission(user.role, "approvals:manage", user.permissions)}
    />
  );
}
