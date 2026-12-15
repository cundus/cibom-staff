import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  kitchenRequests,
  masterRequests,
  outletRequests,
  restockRequests,
  shiftExpenses,
  shifts,
  staffRegistrations,
  stockAllocations,
  transactions,
} from "@/db/schema";
import { hasPermission, type Permission, type Role } from "@/lib/permissions";
import { NAV_BADGE_HREFS } from "@/lib/nav-badges";

/**
 * Jumlah item yang menunggu aksi Admin/Owner untuk setiap menu persetujuan,
 * alokasi stok, permintaan dapur dan gerobak, dan verifikasi pendaftaran staff. Query hanya dijalankan bila
 * user punya permission terkait; role lain langsung mendapat `{}` tanpa
 * menyentuh database.
 *
 * Semua hitungan memakai `COUNT(*)` ringan dan berjalan paralel, memanfaatkan
 * partial index `PENDING`/`DISCREPANCY` yang sudah ada.
 */
export async function getPendingNavBadges(
  role: Role,
  permissions?: readonly Permission[],
): Promise<Record<string, number>> {
  const canManageApprovals = hasPermission(
    role,
    "approvals:manage",
    permissions,
  );
  const canManageStaff = hasPermission(
    role,
    "users:manage_staff",
    permissions,
  );
  const canManageInventory = hasPermission(
    role,
    "inventory:manage",
    permissions,
  );
  if (!canManageApprovals && !canManageStaff && !canManageInventory) return {};

  const [approvals, pendingRegistrations, pendingKitchenRequests, openOutletRequests] = await Promise.all([
    canManageApprovals
      ? Promise.all([
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(shiftExpenses)
            .where(eq(shiftExpenses.status, "PENDING")),
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(transactions)
            .where(
              and(
                eq(transactions.status, "COMPLETED"),
                eq(transactions.qrisStatus, "PENDING"),
              ),
            ),
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(shifts)
            .where(eq(shifts.settlementStatus, "PENDING")),
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(masterRequests)
            .where(eq(masterRequests.status, "PENDING")),
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(stockAllocations)
            .where(eq(stockAllocations.status, "DISCREPANCY")),
          db
            .select({ value: sql<number>`count(*)`.mapWith(Number) })
            .from(restockRequests)
            .innerJoin(shifts, eq(shifts.id, restockRequests.shiftId))
            .where(
              and(
                eq(restockRequests.status, "PENDING"),
                eq(shifts.status, "OPEN"),
              ),
            ),
        ])
      : Promise.resolve(null),
    canManageStaff
      ? db
          .select({ value: sql<number>`count(*)`.mapWith(Number) })
          .from(staffRegistrations)
          .where(eq(staffRegistrations.status, "PENDING"))
      : Promise.resolve(null),
    canManageInventory
      ? db
          .select({ value: sql<number>`count(*)`.mapWith(Number) })
          .from(kitchenRequests)
          .where(eq(kitchenRequests.status, "PENDING"))
      : Promise.resolve(null),
    canManageInventory
      ? db
          .select({ value: sql<number>`count(*)`.mapWith(Number) })
          .from(outletRequests)
          .where(inArray(outletRequests.status, ["PENDING", "DISCREPANCY"]))
      : Promise.resolve(null),
  ]);

  const countOf = (rows: { value: number }[] | null) => rows?.[0]?.value ?? 0;

  const badges: Record<string, number> = {};
  const put = (href: string, value: number) => {
    if (Number.isFinite(value) && value > 0) badges[href] = value;
  };

  if (approvals) {
    const [
      pendingExpenses,
      pendingQris,
      pendingSettlements,
      pendingMasterRequests,
      discrepancyAllocations,
      pendingRestockRequests,
    ] = approvals;

    put(NAV_BADGE_HREFS.expenses, countOf(pendingExpenses));
    put(NAV_BADGE_HREFS.qris, countOf(pendingQris));
    put(NAV_BADGE_HREFS.settlements, countOf(pendingSettlements));
    put(NAV_BADGE_HREFS.masterRequests, countOf(pendingMasterRequests));
    put(
      NAV_BADGE_HREFS.allocations,
      countOf(discrepancyAllocations) + countOf(pendingRestockRequests),
    );
  }

  put(NAV_BADGE_HREFS.kitchenRequests, countOf(pendingKitchenRequests));
  put(NAV_BADGE_HREFS.outletRequests, countOf(openOutletRequests));
  put(NAV_BADGE_HREFS.staffRegistrations, countOf(pendingRegistrations));

  return badges;
}
