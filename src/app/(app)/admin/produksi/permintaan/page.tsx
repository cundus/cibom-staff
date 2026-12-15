import type { Metadata } from "next";
import { KitchenRequestBoard } from "@/components/kitchen-request-board";
import { requirePermission } from "@/lib/auth";
import { listKitchenRequests } from "@/queries/kitchen-requests";

export const metadata: Metadata = {
  title: "Permintaan dapur",
};

export default async function WarehouseRequestPage() {
  await requirePermission("inventory:manage");
  return (
    <KitchenRequestBoard
      side="WAREHOUSE"
      requests={await listKitchenRequests()}
      canOperate
    />
  );
}
