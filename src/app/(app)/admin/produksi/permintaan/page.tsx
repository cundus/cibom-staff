import type { Metadata } from "next";
import { KitchenRequestBoard } from "@/components/kitchen-request-board";
import {
  KitchenRequestHistoryTable,
  parseKitchenRequestPageParams,
} from "@/components/kitchen-request-history";
import { requirePermission } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import {
  listKitchenRequestHistory,
  listPendingKitchenRequests,
} from "@/queries/kitchen-requests";

export const metadata: Metadata = {
  title: "Permintaan dapur",
};

const PATHNAME = "/admin/produksi/permintaan";

export default async function WarehouseRequestPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("inventory:manage");
  const params = await searchParams;
  const { activeTab, tabHrefs, tableState, activeHistoryFilter } =
    parseKitchenRequestPageParams(params, PATHNAME);
  const [pendingRequests, history] = await Promise.all([
    listPendingKitchenRequests(),
    listKitchenRequestHistory(tableState, {
      status: activeHistoryFilter.value ?? undefined,
    }),
  ]);

  const historyContent = (
    <KitchenRequestHistoryTable
      side="WAREHOUSE"
      canOperate
      history={history}
      tableState={tableState}
      activeHistoryFilter={activeHistoryFilter}
      pathname={PATHNAME}
      params={params}
    />
  );

  return (
    <KitchenRequestBoard
      side="WAREHOUSE"
      pendingRequests={pendingRequests}
      historyTotal={history.totalHistory}
      historyContent={historyContent}
      activeTab={activeTab}
      tabHrefs={tabHrefs}
      canOperate
    />
  );
}
