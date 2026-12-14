import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { addDays } from "@/lib/report-filters";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { getProductionOverview } from "@/queries/production";
import {
  getKitchenStockSummary,
  getProductionDailySummary,
  getProductionFormOptions,
  listProductionBatches,
} from "@/queries/production-batches";
import { ProductionWorkspace } from "./production-workspace";

export const metadata: Metadata = {
  title: "Ruang produksi",
};

export default async function ProductionPage() {
  const user = await requirePermission("production:view");
  const canOperate = hasPermission(
    user.role,
    "production:operate",
    user.permissions,
  );
  const canViewCosts = hasPermission(
    user.role,
    "product_hpp:view",
    user.permissions,
  );

  const today = jakartaDateKey();
  const defaultFrom = addDays(today, -6);

  const [
    overview,
    initialBatches,
    initialKitchenStock,
    initialTodaySummary,
    formOptions,
    businessUnits,
  ] = await Promise.all([
    getProductionOverview(),
    listProductionBatches({
      fromKey: defaultFrom,
      toKey: today,
      source: "PRODUCTION",
      includeCosts: canViewCosts,
      page: 1,
      pageSize: 20,
    }),
    getKitchenStockSummary(),
    getProductionDailySummary(today),
    getProductionFormOptions(),
    listActiveBusinessUnits(),
  ]);

  return (
    <ProductionWorkspace
      overview={overview}
      initialBatches={initialBatches}
      initialKitchenStock={initialKitchenStock}
      initialTodaySummary={initialTodaySummary}
      formOptions={formOptions}
      businessUnits={businessUnits}
      canOperate={canOperate}
      canViewCosts={canViewCosts}
      today={today}
      defaultFrom={defaultFrom}
    />
  );
}
