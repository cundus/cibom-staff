import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getBranchList } from "@/queries";
import { BranchManager } from "./branch-manager";

export const metadata: Metadata = {
  title: "Kelola cabang",
};

export default async function BranchPage() {
  await requirePermission("master:manage");
  const branches = await getBranchList();
  return <BranchManager initialBranches={branches} />;
}
