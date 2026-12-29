import { cache } from "react";
import { sql, type SQL } from "drizzle-orm";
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
  stockHandovers,
  transactions,
} from "@/db/schema";
import { hasPermission, type Permission, type Role } from "@/lib/permissions";
import { INCOMPLETE_SHIFTS_HREF, NAV_BADGE_HREFS } from "@/lib/nav-badges";
import { handoverNeedsKitchen } from "./handovers";
import { outletRequestHasMaterial } from "./outlet-requests";
import { shiftIncomplete } from "./shared";

/**
 * Jumlah item yang menunggu aksi Admin/Owner untuk setiap menu persetujuan,
 * alokasi stok, permintaan dapur dan gerobak, dan verifikasi pendaftaran staff.
 * Semua kelompok permission yang aktif dihitung dalam satu query SELECT
 * dengan scalar subquery, sehingga tidak ada round-trip paralel ke database.
 * Role tanpa permission terkait langsung mendapat `{}` tanpa menyentuh DB.
 * Di-cache per request karena layout dan halaman tindak lanjut sama-sama memakainya.
 */
export const getPendingNavBadges = cache(async (
  role: Role,
  permissions?: readonly Permission[],
): Promise<Record<string, number>> => {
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
  const canManageHandovers = hasPermission(
    role,
    "handover:manage",
    permissions,
  );
  if (
    !canManageApprovals &&
    !canManageStaff &&
    !canManageInventory &&
    !canManageHandovers
  ) {
    return {};
  }

  const selects: SQL[] = [];

  if (canManageApprovals) {
    selects.push(
      sql`(SELECT count(*)::int FROM ${shiftExpenses} WHERE ${shiftExpenses.status} = 'PENDING') AS pending_expenses`,
      sql`(SELECT count(*)::int FROM ${transactions} WHERE ${transactions.status} = 'COMPLETED' AND ${transactions.qrisStatus} = 'PENDING') AS pending_qris`,
      sql`(SELECT count(*)::int FROM ${shifts} WHERE ${shifts.settlementStatus} = 'PENDING' AND NOT ${shiftIncomplete}) AS pending_settlements`,
      sql`(SELECT count(*)::int FROM ${shifts} WHERE ${shiftIncomplete}) AS incomplete_shifts`,
      sql`(SELECT count(*)::int FROM ${masterRequests} WHERE ${masterRequests.status} = 'PENDING') AS pending_master_requests`,
      sql`(SELECT count(*)::int FROM ${stockAllocations} WHERE ${stockAllocations.status} = 'DISCREPANCY') AS discrepancy_allocations`,
      sql`(SELECT count(*)::int FROM ${restockRequests} INNER JOIN ${shifts} ON ${shifts.id} = ${restockRequests.shiftId} WHERE ${restockRequests.status} = 'PENDING' AND ${shifts.status} = 'OPEN') AS pending_restock_requests`,
    );
  }

  if (canManageStaff) {
    selects.push(
      sql`(SELECT count(*)::int FROM ${staffRegistrations} WHERE ${staffRegistrations.status} = 'PENDING') AS pending_staff_registrations`,
    );
  }

  if (canManageHandovers) {
    selects.push(
      sql`(SELECT count(*)::int FROM ${stockHandovers} WHERE ${handoverNeedsKitchen()}) AS waiting_handovers`,
    );
  }

  if (canManageInventory) {
    selects.push(
      sql`(SELECT count(*)::int FROM ${kitchenRequests} WHERE ${kitchenRequests.status} = 'PENDING') AS pending_kitchen_requests`,
      sql`(SELECT count(*)::int FROM ${outletRequests} WHERE ${outletRequests.status} = 'DISCREPANCY' OR (${outletRequests.status} = 'PENDING' AND ${outletRequestHasMaterial})) AS open_outlet_requests`,
    );
  }

  const result = await db.execute(
    sql`SELECT ${sql.join(selects, sql`, `)}`,
  );
  const row = result.rows[0];

  const count = (key: string): number => {
    const value = row?.[key];
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : 0;
    }
    if (typeof value === "string") {
      const parsed = Number(value);
      return Number.isFinite(parsed) ? parsed : 0;
    }
    return 0;
  };

  const badges: Record<string, number> = {};
  const put = (href: string, value: number) => {
    if (Number.isFinite(value) && value > 0) badges[href] = value;
  };

  if (canManageApprovals) {
    put(NAV_BADGE_HREFS.expenses, count("pending_expenses"));
    put(NAV_BADGE_HREFS.qris, count("pending_qris"));
    put(NAV_BADGE_HREFS.settlements, count("pending_settlements"));
    put(INCOMPLETE_SHIFTS_HREF, count("incomplete_shifts"));
    put(NAV_BADGE_HREFS.masterRequests, count("pending_master_requests"));
    put(
      NAV_BADGE_HREFS.allocations,
      count("discrepancy_allocations") + count("pending_restock_requests"),
    );
  }

  if (canManageHandovers) {
    put(NAV_BADGE_HREFS.handovers, count("waiting_handovers"));
  }

  if (canManageInventory) {
    put(NAV_BADGE_HREFS.kitchenRequests, count("pending_kitchen_requests"));
    put(NAV_BADGE_HREFS.outletRequests, count("open_outlet_requests"));
  }

  if (canManageStaff) {
    put(
      NAV_BADGE_HREFS.staffRegistrations,
      count("pending_staff_registrations"),
    );
  }

  return badges;
});
