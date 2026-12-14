import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/permissions";
import { listBusinessUnits } from "@/queries/business-units";
import { listMaterialUnits } from "@/queries/material-units";
import { listRawMaterials } from "@/queries/raw-materials";
import { RawMaterialManager } from "./raw-material-manager";

export const metadata: Metadata = {
  title: "Data barang",
};

export default async function RawMaterialsPage() {
  const user = await requirePermission("inventory:view");
  const canEditMaster = hasAnyPermission(
    user.role,
    ["inventory:manage", "inventory:master"],
    user.permissions,
  );

  const [materials, businessUnits, units] = await Promise.all([
    listRawMaterials(),
    listBusinessUnits(),
    listMaterialUnits(),
  ]);

  return (
    <RawMaterialManager
      initialMaterials={materials}
      businessUnits={businessUnits}
      initialUnits={units}
      canEditMaster={canEditMaster}
    />
  );
}
