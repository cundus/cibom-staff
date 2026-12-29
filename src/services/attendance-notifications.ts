import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  shiftAttendances,
  shiftMembers,
  shifts,
  users,
} from "@/db/schema";
import { attendanceFlags } from "@/lib/attendance";
import { formatTime, jakartaDateKey } from "@/lib/format";
import type { AdminNotification } from "./admin-notifications";

const dayHref = (openedAt: Date) =>
  `/admin/absen?tanggal=${jakartaDateKey(openedAt)}`;

/** Absen yang bertanda (terlambat, jauh, tanpa foto, dsb.); `null` bila wajar. */
export async function attendanceFlagNotification(
  id: string,
): Promise<AdminNotification | null> {
  const [row] = await db
    .select({
      record: shiftAttendances,
      staffName: users.name,
      branchName: branches.name,
      openedAt: shifts.openedAt,
    })
    .from(shiftAttendances)
    .innerJoin(shifts, eq(shifts.id, shiftAttendances.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shiftAttendances.staffId))
    .where(eq(shiftAttendances.id, id))
    .limit(1);
  if (!row) return null;
  const flags = attendanceFlags(row.record);
  if (flags.length === 0) return null;
  const label = row.record.kind === "IN" ? "masuk" : "pulang";
  return {
    title: `Absen ${label}: ${row.branchName}`,
    body: `${row.staffName}, jam ${formatTime(row.record.recordedAt)}. ${flags.join(", ")}.`,
    url: dayHref(row.openedAt),
    tag: `attendance-${id}`,
    permissions: ["reports:view"],
  };
}

/** Shift ditutup padahal ada orang yang tidak pernah absen masuk. */
export async function missingAttendanceNotification(
  shiftId: string,
): Promise<AdminNotification | null> {
  const rows = await db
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
        eq(shiftMembers.shiftId, shiftId),
        // Shift yang dibuka kembali untuk koreksi sudah pernah dikabarkan.
        eq(shifts.reopenCount, 0),
        sql`not exists (select 1 from ${shiftAttendances} where ${shiftAttendances.shiftId} = ${shiftMembers.shiftId} and ${shiftAttendances.staffId} = ${shiftMembers.staffId} and ${shiftAttendances.kind} = 'IN')`,
      ),
    )
    .orderBy(users.name);
  if (rows.length === 0) return null;
  return {
    title: `Tidak absen masuk: ${rows[0].branchName}`,
    body: `${rows.map((row) => row.staffName).join(" & ")} jaga sampai shift ditutup tanpa absen masuk.`,
    url: dayHref(rows[0].openedAt),
    tag: `attendance-missing-${shiftId}`,
    permissions: ["reports:view"],
  };
}
