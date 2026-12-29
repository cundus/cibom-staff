import { and, eq, gte, inArray, isNull, lt, max, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  shiftAttendances,
  shiftExpenses,
  shiftMembers,
  shifts,
  transactions,
  users,
} from "@/db/schema";
import { formatDate, jakartaDateKey } from "@/lib/format";
import { jakartaMidnight, nextJakartaMidnight } from "@/lib/jakarta-midnight";
import { calculateExpectedCash } from "@/lib/shift-cash";
import { INCOMPLETE_SHIFTS_HREF } from "@/lib/nav-badges";
import { shiftStaffNames } from "@/queries/shared";
import { getShiftTotals } from "@/queries/shifts";
import type { AdminNotification } from "./admin-notifications";
import { missingAttendanceNotification } from "./attendance-notifications";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { cancelPendingRestocksForShift } from "./shifts";

const AUTO_CLOSE_REASON = "Shift lupa ditutup, ditutup sistem jam 00.00";
const DAY_MS = 86_400_000;
/** Yang baru menutup shift menjelang tengah malam masih diberi waktu absen. */
const ATTENDANCE_GRACE_MS = 30 * 60_000;

type ClosedShift = { shiftId: string; branchName: string; staffNames: string };

/** Mulai berjalan; shift yang dibuka kembali admin dihitung dari saat itu. */
const runningSince = sql`greatest(${shifts.openedAt}, coalesce(${shifts.reopenedAt}, ${shifts.openedAt}))`;

/**
 * Tutup satu shift yang lupa ditutup. Uang, selisih, dan hitungan barang
 * sengaja dibiarkan `null` ("belum diisi"), bukan 0, supaya tidak terbaca
 * sebagai kas kurang. `null` bila shift sudah ditutup orang lain.
 */
async function autoCloseShift(
  shiftId: string,
  now: Date,
): Promise<ClosedShift | null> {
  return db.transaction(async (tx) => {
    const [shift] = await tx
      .select()
      .from(shifts)
      .where(eq(shifts.id, shiftId))
      .for("update")
      .limit(1);
    if (!shift || shift.status !== "OPEN") return null;
    const since =
      shift.reopenedAt && shift.reopenedAt > shift.openedAt
        ? shift.reopenedAt
        : shift.openedAt;
    if (since >= jakartaMidnight(now)) return null;

    const [[sale], [expense]] = [
      await tx
        .select({ at: max(transactions.createdAt) })
        .from(transactions)
        .where(eq(transactions.shiftId, shiftId)),
      await tx
        .select({ at: max(shiftExpenses.createdAt) })
        .from(shiftExpenses)
        .where(eq(shiftExpenses.shiftId, shiftId)),
    ];
    // Tercatat tutup jam 00.00 walau pemeriksaannya terlambat, tetapi tidak
    // pernah lebih awal dari catatan terakhir di shift itu.
    const closedAt = new Date(
      Math.max(
        nextJakartaMidnight(since).getTime(),
        sale?.at?.getTime() ?? 0,
        expense?.at?.getTime() ?? 0,
      ),
    );

    const totals = await getShiftTotals(shiftId, tx);
    const expectedCash = calculateExpectedCash(
      shift.openingCash,
      totals.totalCashSales,
      totals.totalExpenses,
    );
    const snapshot = {
      totalSales: totals.totalSales,
      totalCashSales: totals.totalCashSales,
      totalQrisSales: totals.totalQrisSales,
      totalTransactions: totals.totalTransactions,
      totalItemsSold: totals.totalItemsSold,
    };
    await tx
      .update(shifts)
      .set({
        status: "CLOSED",
        closedAt,
        closedById: null,
        closingCash: null,
        expectedCash,
        cashDifference: null,
        settlementStatus: "PENDING",
        autoClosedAt: now,
        completedAt: null,
        completedById: null,
        ...snapshot,
      })
      .where(eq(shifts.id, shiftId));

    await cancelPendingRestocksForShift(
      tx,
      shiftId,
      null,
      "Otomatis dibatalkan karena shift ditutup sistem.",
    );
    await recordAudit(
      {
        actorId: null,
        action: AUDIT_ACTIONS.SHIFT_AUTO_CLOSE,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason: AUTO_CLOSE_REASON,
        before: {
          status: shift.status,
          branchId: shift.branchId,
          staffId: shift.staffId,
          openedAt: shift.openedAt.toISOString(),
        },
        after: {
          status: "CLOSED",
          settlementStatus: "PENDING",
          closedAt: closedAt.toISOString(),
          closingCash: null,
          expectedCash,
          cashDifference: null,
          totals: snapshot,
        },
      },
      tx,
    );

    const [names] = await tx
      .select({ branchName: branches.name, staffNames: shiftStaffNames })
      .from(shifts)
      .innerJoin(branches, eq(branches.id, shifts.branchId))
      .where(eq(shifts.id, shiftId))
      .limit(1);
    return { shiftId, ...names };
  });
}

/**
 * Orang yang sudah absen masuk tetapi belum absen pulang, dari shift yang
 * ditutup sebelum tengah malam. Setiap shift hanya diperiksa sekali walau
 * pemeriksaan malam berjalan di beberapa server.
 */
async function claimMissingAttendanceOut(midnight: Date, now: Date) {
  const checked = await db
    .update(shifts)
    .set({ attendanceOutCheckedAt: now })
    .where(
      and(
        eq(shifts.status, "CLOSED"),
        isNull(shifts.attendanceOutCheckedAt),
        isNull(shifts.autoClosedAt),
        // Shift yang dibuka kembali untuk koreksi tidak meminta absen lagi.
        eq(shifts.reopenCount, 0),
        gte(shifts.closedAt, new Date(midnight.getTime() - 2 * DAY_MS)),
        lt(shifts.closedAt, new Date(midnight.getTime() - ATTENDANCE_GRACE_MS)),
      ),
    )
    .returning({ id: shifts.id });
  if (checked.length === 0) return [];

  const recorded = (kind: "IN" | "OUT") =>
    sql`exists (select 1 from ${shiftAttendances} where ${shiftAttendances.shiftId} = ${shiftMembers.shiftId} and ${shiftAttendances.staffId} = ${shiftMembers.staffId} and ${shiftAttendances.kind} = ${kind})`;
  return db
    .select({
      staffName: users.name,
      branchName: branches.name,
      openedAt: shifts.openedAt,
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shiftMembers.staffId))
    .where(
      and(
        inArray(
          shiftMembers.shiftId,
          checked.map((shift) => shift.id),
        ),
        recorded("IN"),
        sql`not ${recorded("OUT")}`,
      ),
    )
    .orderBy(branches.name, users.name);
}

type MissingOut = Awaited<ReturnType<typeof claimMissingAttendanceOut>>;

export type NightlyResult = {
  closed: ClosedShift[];
  missingOut: MissingOut;
  failed: number;
};

/**
 * Pemeriksaan jam 00.00 WIB: tutup shift dari hari sebelumnya yang lupa
 * ditutup, lalu kumpulkan yang belum absen pulang. Aman dijalankan berulang
 * dan bersamaan; satu shift yang gagal tidak menahan shift lain.
 */
export async function runNightlyCheck(now = new Date()): Promise<NightlyResult> {
  const midnight = jakartaMidnight(now);
  const overdue = await db
    .select({ id: shifts.id })
    .from(shifts)
    .where(and(eq(shifts.status, "OPEN"), lt(runningSince, midnight)));

  const closed: ClosedShift[] = [];
  let failed = 0;
  for (const { id } of overdue) {
    try {
      const shift = await autoCloseShift(id, now);
      if (shift) closed.push(shift);
    } catch (error) {
      failed += 1;
      console.error("[CIBOM tutup otomatis]", id, error);
    }
  }

  let missingOut: MissingOut = [];
  try {
    missingOut = await claimMissingAttendanceOut(midnight, now);
  } catch (error) {
    failed += 1;
    console.error("[CIBOM cek absen pulang]", error);
  }
  return { closed, missingOut, failed };
}

const MAX_NAMES = 5;

function listNames(names: string[]) {
  const rest = names.length - MAX_NAMES;
  return [
    ...names.slice(0, MAX_NAMES),
    ...(rest > 0 ? [`+${rest} lainnya`] : []),
  ].join(", ");
}

/** Kabar untuk admin dari satu pemeriksaan malam. */
export async function nightlyNotifications({
  closed,
  missingOut,
}: NightlyResult): Promise<(AdminNotification | null)[]> {
  const today = jakartaDateKey();
  const lastDay = missingOut
    .map((person) => person.openedAt)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  return [
    closed.length > 0
      ? {
          title: `${closed.length} shift lupa ditutup`,
          body: `Ditutup sistem: ${listNames(
            closed.map((shift) => `${shift.branchName} (${shift.staffNames})`),
          )}. Uang, sisa barang, dan absen pulang belum diisi.`,
          url: INCOMPLETE_SHIFTS_HREF,
          tag: `auto-close-${today}`,
          permissions: ["approvals:manage"],
        }
      : null,
    ...(await Promise.all(
      closed.map((shift) => missingAttendanceNotification(shift.shiftId)),
    )),
    lastDay
      ? {
          title: "Belum absen pulang",
          body: `${listNames(
            missingOut.map(
              (person) =>
                `${person.staffName} (${person.branchName}, ${formatDate(person.openedAt, { year: undefined })})`,
            ),
          )}.`,
          url: `/admin/absen?tanggal=${jakartaDateKey(lastDay)}`,
          tag: `attendance-out-${today}`,
          permissions: ["reports:view"],
        }
      : null,
  ];
}
