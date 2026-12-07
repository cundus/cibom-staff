import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import {
  getActiveShift,
  getAvailableAllocationsForStaff,
  getBranchOptions,
  getProductOptions,
} from "@/queries";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { OpenShiftForm } from "./open-shift-form";

export const metadata: Metadata = {
  title: "Buka shift",
};

export default async function OpenShiftPage() {
  const user = await requirePermission("shift:operate");
  const activeShift = await getActiveShift(user.id);
  if (activeShift) redirect("/shift/pos");

  const today = jakartaDateKey();
  const [branches, products, allocations, businessUnits] = await Promise.all([
    getBranchOptions(),
    getProductOptions(),
    getAvailableAllocationsForStaff(user.id, today),
    listActiveBusinessUnits(),
  ]);

  return (
    <OpenShiftForm
      branches={branches}
      products={products}
      allocations={allocations}
      businessUnits={businessUnits}
      canManageMaster={hasPermission(
        user.role,
        "master:manage",
        user.permissions,
      )}
    />
  );
}
