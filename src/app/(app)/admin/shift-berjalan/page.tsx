import type { Metadata } from "next";
import { getLiveOpenShifts } from "@/queries/live-shifts";
import { getProductOptions } from "@/queries/products";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { formatTime } from "@/lib/format";
import { LiveShiftsBoard } from "./live-shifts-board";

export const metadata: Metadata = {
  title: "Shift berjalan",
};

export default async function LiveShiftsPage() {
  const user = await requirePermission("admin:dashboard");
  const [shifts, products] = await Promise.all([
    getLiveOpenShifts(),
    getProductOptions(),
  ]);

  return (
    <LiveShiftsBoard
      initialShifts={shifts}
      products={products}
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
