import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { getBranchList } from "@/lib/queries";
import { BranchManager } from "./branch-manager";

export const metadata: Metadata = {
  title: "Kelola cabang",
};

export default async function BranchPage() {
  await requireAdmin();
  const branches = await getBranchList();
  return <BranchManager initialBranches={branches} />;
}
