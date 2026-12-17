import type { Metadata } from "next";
import { KitchenRequestBoard } from "@/components/kitchen-request-board";
import {
  KitchenRequestHistoryTable,
  parseKitchenRequestPageParams,
} from "@/components/kitchen-request-history";
import { requirePermission } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import { hasPermission } from "@/lib/permissions";
import {
  listKitchenMaterials,
  listKitchenRequestHistory,
  listPendingKitchenRequests,
} from "@/queries/kitchen-requests";
import { getProductionFormOptions } from "@/queries/production-batches";

export const metadata: Metadata = {
  title: "Minta barang",
};

const PATHNAME = "/produksi/permintaan";

export default async function KitchenRequestPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("production:view");
  const params = await searchParams;
  const { activeTab, tabHrefs, tableState, activeHistoryFilter } =
    parseKitchenRequestPageParams(params, PATHNAME);
  const canOperate = hasPermission(
    user.role,
    "production:operate",
    user.permissions,
  );
  const [pendingRequests, history, materials, options] = await Promise.all([
    listPendingKitchenRequests(),
    listKitchenRequestHistory(tableState, {
      status: activeHistoryFilter.value ?? undefined,
    }),
    listKitchenMaterials(),
    getProductionFormOptions(),
  ]);

  const historyContent = (
    <KitchenRequestHistoryTable
      side="KITCHEN"
      canOperate={canOperate}
      history={history}
      tableState={tableState}
      activeHistoryFilter={activeHistoryFilter}
      pathname={PATHNAME}
      params={params}
    />
  );

  return (
    <KitchenRequestBoard
      side="KITCHEN"
      pendingRequests={pendingRequests}
      historyTotal={history.totalHistory}
      historyContent={historyContent}
      activeTab={activeTab}
      tabHrefs={tabHrefs}
      materials={materials}
      products={options.products}
      canOperate={canOperate}
    />
  );
}
