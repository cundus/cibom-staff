import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth";
import { getKitchenPricing } from "@/queries/kitchen-costs";
import { KitchenCostManager } from "./kitchen-cost-manager";

export const metadata: Metadata = {
  title: "Biaya & harga dapur",
};

export default async function KitchenCostsPage() {
  await requireOwner();
  return <KitchenCostManager pricing={await getKitchenPricing()} />;
}
