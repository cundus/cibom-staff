import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listBusinessUnits } from "@/queries/business-units";
import { listRawMaterials } from "@/queries/raw-materials";
import { RawMaterialManager } from "./raw-material-manager";

export const metadata: Metadata = {
  title: "Bahan baku",
};

export default async function RawMaterialsPage() {
  const user = await requirePermission("inventory:view");
  const canManage = hasPermission(
    user.role,
    "inventory:manage",
    user.permissions,
  );

  const [materials, businessUnits] = await Promise.all([
    listRawMaterials(),
    listBusinessUnits(),
  ]);

  return (
    <RawMaterialManager
      initialMaterials={materials}
      businessUnits={businessUnits}
      canManage={canManage}
    />
  );
}
