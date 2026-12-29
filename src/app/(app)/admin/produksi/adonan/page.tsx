import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { listDoughs, listLatestDoughResults } from "@/queries/doughs";
import { getProductionFormOptions } from "@/queries/production-batches";
import { DoughManager } from "./dough-manager";

export const metadata: Metadata = {
  title: "Atur adonan",
};

export default async function DoughsPage() {
  const user = await requirePermission("inventory:manage");
  const canViewCosts = hasPermission(
    user.role,
    "product_hpp:view",
    user.permissions,
  );
  const [doughs, options, results] = await Promise.all([
    listDoughs(),
    getProductionFormOptions(),
    canViewCosts ? listLatestDoughResults() : [],
  ]);

  return (
    <DoughManager
      doughs={doughs}
      results={results}
      materials={options.materials.map(({ id, name }) => ({ id, name }))}
      products={options.products.map(({ id, name }) => ({ id, name }))}
    />
  );
}
