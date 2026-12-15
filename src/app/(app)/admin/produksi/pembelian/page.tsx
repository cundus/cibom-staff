import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { jakartaDateKey } from "@/lib/format";
import { addDays } from "@/lib/report-filters";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { listActiveRawMaterials } from "@/queries/raw-materials";
import {
  listLastPurchases,
  listRawMaterialPurchases,
} from "@/queries/raw-material-purchases";
import { PurchaseManager } from "./purchase-manager";

export const metadata: Metadata = {
  title: "Belanja barang",
};

export default async function RawMaterialPurchasesPage() {
  const user = await requirePermission("inventory:view");
  const canManage = hasPermission(
    user.role,
    "inventory:manage",
    user.permissions,
  );

  const today = jakartaDateKey();
  const defaultFrom = addDays(today, -29);

  const [
    initialPurchases,
    rawMaterials,
    lastPurchases,
    businessUnits,
  ] = await Promise.all([
    listRawMaterialPurchases({
      fromKey: defaultFrom,
      toKey: today,
      page: 1,
      pageSize: 20,
    }),
    listActiveRawMaterials(),
    listLastPurchases(),
    listActiveBusinessUnits(),
  ]);

  return (
    <PurchaseManager
      initialPurchases={initialPurchases}
      rawMaterials={rawMaterials}
      lastPurchases={lastPurchases}
      businessUnits={businessUnits}
      canManage={canManage}
      today={today}
      defaultFrom={defaultFrom}
    />
  );
}
