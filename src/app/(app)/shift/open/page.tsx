import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import {
  getActiveShift,
  getBranchOptions,
  getProductOptions,
} from "@/queries";
import { OpenShiftForm } from "./open-shift-form";

export const metadata: Metadata = {
  title: "Buka shift",
};

export default async function OpenShiftPage() {
  const user = await requirePermission("shift:operate");
  const activeShift = await getActiveShift(user.id);
  if (activeShift) redirect("/shift/pos");

  const [branches, products] = await Promise.all([
    getBranchOptions(),
    getProductOptions(),
  ]);

  return <OpenShiftForm branches={branches} products={products} />;
}
