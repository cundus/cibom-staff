import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  masterRequests,
  restockRequests,
  shiftExpenses,
  shifts,
  stockAllocations,
  transactions,
} from "@/db/schema";
import { hasPermission, type Permission, type Role } from "@/lib/permissions";
import { NAV_BADGE_HREFS } from "@/lib/nav-badges";

/**
 * Jumlah item yang menunggu aksi Admin/Owner untuk setiap menu persetujuan &
 * alokasi stok. Query hanya dijalankan bila user punya `approvals:manage`;
 * role lain langsung mendapat `{}` tanpa menyentuh database.
 *
 * Semua hitungan memakai `COUNT(*)` ringan dan berjalan paralel, memanfaatkan
 * partial index `PENDING`/`DISCREPANCY` yang sudah ada.
 */
export async function getPendingNavBadges(
  role: Role,
  permissions?: readonly Permission[],
): Promise<Record<string, number>> {
  if (!hasPermission(role, "approvals:manage", permissions)) return {};

  const [
    pendingExpenses,
    pendingQris,
    pendingSettlements,
    pendingMasterRequests,
    discrepancyAllocations,
    pendingRestockRequests,
  ] = await Promise.all([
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
        and(eq(restockRequests.status, "PENDING"), eq(shifts.status, "OPEN")),
      ),
  ]);

  const countOf = (rows: { value: number }[]) => rows[0]?.value ?? 0;

  const badges: Record<string, number> = {};
  const put = (href: string, value: number) => {
    if (Number.isFinite(value) && value > 0) badges[href] = value;
  };

  put(NAV_BADGE_HREFS.expenses, countOf(pendingExpenses));
  put(NAV_BADGE_HREFS.qris, countOf(pendingQris));
  put(NAV_BADGE_HREFS.settlements, countOf(pendingSettlements));
  put(NAV_BADGE_HREFS.masterRequests, countOf(pendingMasterRequests));
  put(
    NAV_BADGE_HREFS.allocations,
    countOf(discrepancyAllocations) + countOf(pendingRestockRequests),
  );

  return badges;
}
