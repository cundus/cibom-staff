import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { shifts } from "@/db/schema";
import { jakartaDateKey, jakartaRange } from "@/lib/format";
import { countActiveBranches } from "./branches";
import {
  getDailySeries,
  getRecentTransactionList,
  getSalesMetrics,
  getTopProducts,
} from "./sales";
import {
  getActiveShift,
  getLastClosedShift,
  getOpenShiftsOverview,
} from "./shifts";
import { countActiveStaff } from "./users";

function lastSevenDays() {
  const todayKey = jakartaDateKey();
  const weekStartKey = jakartaDateKey(new Date(Date.now() - 6 * 86_400_000));
  return {
    todayKey,
    weekStartKey,
    today: jakartaRange(todayKey, todayKey),
    week: jakartaRange(weekStartKey, todayKey),
  };
}

export async function getStaffDashboardData(staffId: string) {
  const range = lastSevenDays();

  // Nothing below depends on another query, so request everything at once
  // instead of serially to keep the dashboard at one database round-trip
  // depth per aggregation.
  const [activeShift, today, lastClosed, week] = await Promise.all([
    getActiveShift(staffId),
    getSalesMetrics({ ...range.today, staffId }),
    getLastClosedShift(staffId),
    getSalesMetrics({ ...range.week, staffId }),
  ]);

  return { activeShift, today, week, lastClosed };
}

async function countShiftsClosedBetween(from: Date, to: Date) {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(shifts)
    .where(
      and(
        eq(shifts.status, "CLOSED"),
        gte(shifts.closedAt, from),
        lte(shifts.closedAt, to),
      ),
    );
  return row?.count ?? 0;
}

export async function getAdminDashboardData() {
  const range = lastSevenDays();

  // The dashboard is read-only and every query is independent, so fetch the
  // whole snapshot in a single concurrent batch.
  const [
    today,
    week,
    series,
    topProducts,
    recentTransactions,
    activeShifts,
    staffCount,
    closedToday,
    branchCount,
  ] = await Promise.all([
    getSalesMetrics(range.today),
    getSalesMetrics(range.week),
    getDailySeries(range.week),
    getTopProducts(range.today, 5),
    getRecentTransactionList(range.today, 6),
    getOpenShiftsOverview(),
    countActiveStaff(),
    countShiftsClosedBetween(range.today.from, range.today.to),
    countActiveBranches(),
  ]);

  return {
    today,
    week,
    series,
    topProducts,
    recentTransactions,
    activeShifts,
    staffCount,
    closedToday,
    branchCount,
    activeShiftCount: activeShifts.length,
    todayKey: range.todayKey,
    weekStartKey: range.weekStartKey,
  };
}
