import type { Metadata } from "next";
import { getLiveOpenShifts } from "@/queries/live-shifts";
import {
  getCachedBusinessUnits,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { listOutletMaterials } from "@/queries/outlet-requests";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { isUuid } from "@/lib/validation";
import { formatTime } from "@/lib/format";
import { LiveShiftsBoard } from "./live-shifts-board";

export const metadata: Metadata = {
  title: "Shift berjalan",
};

export default async function LiveShiftsPage({
  searchParams,
}: {
  searchParams: Promise<{ businessUnitId?: string }>;
}) {
  const user = await requirePermission("admin:dashboard");
  const params = await searchParams;
  const businessUnitId = isUuid(params.businessUnitId)
    ? params.businessUnitId
    : undefined;
  const [shifts, products, materials, businessUnits] = await Promise.all([
    getLiveOpenShifts(businessUnitId),
    getCachedProductOptions(),
    listOutletMaterials(),
    getCachedBusinessUnits(),
  ]);

  return (
    <LiveShiftsBoard
      initialShifts={shifts}
      products={products}
      materials={materials}
      businessUnits={businessUnits}
      businessUnitId={businessUnitId}
      updatedAtLabel={formatTime(new Date())}
      canManageApprovals={hasPermission(
        user.role,
        "approvals:manage",
        user.permissions,
      )}
      canManageReversal={hasPermission(
        user.role,
        "reversal:manage",
        user.permissions,
      )}
    />
  );
}
