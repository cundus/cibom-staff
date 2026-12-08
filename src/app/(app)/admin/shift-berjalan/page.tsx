import type { Metadata } from "next";
import { getLiveOpenShifts } from "@/queries/live-shifts";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { getProductOptions } from "@/queries/products";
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
  const [shifts, products, businessUnits] = await Promise.all([
    getLiveOpenShifts(businessUnitId),
    getProductOptions(),
    listActiveBusinessUnits(),
  ]);

  return (
    <LiveShiftsBoard
      initialShifts={shifts}
      products={products}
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
