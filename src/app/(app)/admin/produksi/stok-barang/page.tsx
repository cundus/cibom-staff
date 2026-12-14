import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listRawMaterials } from "@/queries/raw-materials";
import { StockManager } from "./stock-manager";

export const metadata: Metadata = {
  title: "Stok barang",
};

export default async function MaterialStockPage() {
  const user = await requirePermission("inventory:view");
  const canManage = hasPermission(
    user.role,
    "inventory:manage",
    user.permissions,
  );

  return (
    <StockManager
      initialMaterials={await listRawMaterials()}
      canManage={canManage}
    />
  );
}
