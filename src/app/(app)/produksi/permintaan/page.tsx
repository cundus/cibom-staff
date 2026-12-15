import type { Metadata } from "next";
import { KitchenRequestBoard } from "@/components/kitchen-request-board";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import {
  listKitchenMaterials,
  listKitchenRequests,
} from "@/queries/kitchen-requests";
import { getProductionFormOptions } from "@/queries/production-batches";

export const metadata: Metadata = {
  title: "Minta barang",
};

export default async function KitchenRequestPage() {
  const user = await requirePermission("production:view");
  const [requests, materials, options] = await Promise.all([
    listKitchenRequests(),
    listKitchenMaterials(),
    getProductionFormOptions(),
  ]);

  return (
    <KitchenRequestBoard
      side="KITCHEN"
      requests={requests}
      materials={materials}
      products={options.products}
      canOperate={hasPermission(
        user.role,
        "production:operate",
        user.permissions,
      )}
    />
  );
}
