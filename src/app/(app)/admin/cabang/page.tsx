import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getBranchList } from "@/queries";
import { listBusinessUnits } from "@/queries/business-units";
import { BranchManager } from "./branch-manager";

export const metadata: Metadata = {
  title: "Kelola cabang",
};

export default async function BranchPage() {
  await requirePermission("master:manage");
  const [branches, businessUnits] = await Promise.all([
    getBranchList(),
    listBusinessUnits(),
  ]);
  return (
    <BranchManager
      initialBranches={branches}
      businessUnits={businessUnits}
    />
  );
}
