import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { listBusinessUnits } from "@/queries/business-units";
import { BusinessUnitManager } from "./business-unit-manager";

export const metadata: Metadata = {
  title: "Kelola unit usaha",
};

export default async function BusinessUnitPage() {
  await requirePermission("master:manage");
  const businessUnits = await listBusinessUnits();
  return <BusinessUnitManager initialBusinessUnits={businessUnits} />;
}
