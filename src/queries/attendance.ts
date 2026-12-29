import { and, asc, desc, eq, gte, isNotNull, isNull, lte, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  branches,
  shiftAttendances,
  shiftMembers,
  shifts,
  users,
} from "@/db/schema";
import {
  ATTENDANCE_OUT_WINDOW_HOURS,
  distanceMeters,
  type AttendanceKind,
} from "@/lib/attendance";
import { jakartaRange } from "@/lib/format";

/** Saat orang ini selesai jaga: keluar lebih dulu, atau shift ditutup. */
const endedAt = sql`coalesce(${shiftMembers.leftAt}, ${shifts.closedAt})`;

function recorded(kind: AttendanceKind) {
  return sql`exists (select 1 from ${shiftAttendances} where ${shiftAttendances.shiftId} = ${shiftMembers.shiftId} and ${shiftAttendances.staffId} = ${shiftMembers.staffId} and ${shiftAttendances.kind} = ${kind})`;
}

/**
 * Absen yang masih ditunggu dari staff ini: masuk selama ikut shift berjalan,
 * atau pulang bila baru saja selesai jaga. Shift yang dibuka kembali admin
 * hanya untuk koreksi, jadi tidak meminta absen lagi.
 */
export async function getPendingAttendance(staffId: string) {
  const [row] = await db
    .select({
      shiftId: shifts.id,
      branchName: branches.name,
      isActive: shiftMembers.isActive,
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(
      and(
        eq(shiftMembers.staffId, staffId),
        eq(shifts.reopenCount, 0),
        ne(shifts.status, "CANCELLED"),
        or(
          and(eq(shiftMembers.isActive, true), sql`not ${recorded("IN")}`),
          and(
            eq(shiftMembers.isActive, false),
            sql`${endedAt} > now() - make_interval(hours => ${ATTENDANCE_OUT_WINDOW_HOURS}::int)`,
            sql`not ${recorded("OUT")}`,
          ),
        ),
      ),
    )
    // Sudah mulai jaga di tempat lain: yang aktif didahulukan.
    .orderBy(desc(shiftMembers.isActive), desc(shifts.openedAt))
    .limit(1);
  if (!row) return null;
  const kind: AttendanceKind = row.isActive ? "IN" : "OUT";
  return { shiftId: row.shiftId, branchName: row.branchName, kind };
}

/** Layar tutup shift perlu meminta foto absen pulang? */
export async function needsAttendanceOut(shiftId: string, staffId: string) {
  const [row] = await db
    .select({ shiftId: shiftMembers.shiftId })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .where(
      and(
        eq(shiftMembers.shiftId, shiftId),
        eq(shiftMembers.staffId, staffId),
        eq(shifts.reopenCount, 0),
        sql`not ${recorded("OUT")}`,
      ),
    )
    .limit(1);
  return Boolean(row);
}

/**
 * Absen tiap orang per shift, untuk admin. Jarak memakai angka saat absen;
 * bila titik cabang baru disetujui sesudahnya, dihitung dari titik sekarang.
 */
export async function listShiftAttendance(
  filter: { shiftId: string } | { dateKey: string; branchId?: string },
) {
  const clauses: SQL[] = [];
  if ("shiftId" in filter) {
    clauses.push(eq(shifts.id, filter.shiftId));
  } else {
    const { from, to } = jakartaRange(filter.dateKey, filter.dateKey);
    clauses.push(gte(shifts.openedAt, from), lte(shifts.openedAt, to));
    clauses.push(ne(shifts.status, "CANCELLED"));
    if (filter.branchId) clauses.push(eq(shifts.branchId, filter.branchId));
  }
  const rows = await db
    .select({
      shiftId: shifts.id,
      openedAt: shifts.openedAt,
      staffId: users.id,
      staffName: users.name,
      isActive: shiftMembers.isActive,
      branchId: branches.id,
      branchName: branches.name,
      branchLatitude: branches.latitude,
      branchLongitude: branches.longitude,
      record: shiftAttendances,
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shiftMembers.staffId))
    .leftJoin(
      shiftAttendances,
      and(
        eq(shiftAttendances.shiftId, shiftMembers.shiftId),
        eq(shiftAttendances.staffId, shiftMembers.staffId),
      ),
    )
    .where(and(...clauses))
    .orderBy(asc(branches.name), asc(shifts.openedAt), asc(shiftMembers.joinedAt));

  const people = new Map<string, AttendancePerson>();
  for (const row of rows) {
    const key = `${row.shiftId}:${row.staffId}`;
    let person = people.get(key);
    if (!person) {
      person = {
        key,
        shiftId: row.shiftId,
        openedAt: row.openedAt.toISOString(),
        staffName: row.staffName,
        branchName: row.branchName,
        isActive: row.isActive,
        in: null,
        out: null,
      };
      people.set(key, person);
    }
    const record = row.record;
    if (!record) continue;
    const point =
      record.latitude !== null && record.longitude !== null
        ? { latitude: record.latitude, longitude: record.longitude }
        : null;
    const branchPoint =
      row.branchLatitude !== null && row.branchLongitude !== null
        ? { latitude: row.branchLatitude, longitude: row.branchLongitude }
        : null;
    person[record.kind === "IN" ? "in" : "out"] = {
      id: record.id,
      kind: record.kind,
      recordedAt: record.recordedAt.toISOString(),
      photoKey: record.photoKey,
      photoIssue: record.photoIssue,
      point,
      accuracyM: record.accuracyM,
      locationIssue: record.locationIssue,
      distanceM:
        record.distanceM ??
        (point && branchPoint ? distanceMeters(point, branchPoint) : null),
      scheduledTime: record.scheduledTime,
      offMinutes: record.offMinutes,
    };
  }
  return [...people.values()];
}

export type AttendanceRecord = {
  id: string;
  kind: AttendanceKind;
  recordedAt: string;
  photoKey: string | null;
  photoIssue: string | null;
  point: { latitude: number; longitude: number } | null;
  accuracyM: number | null;
  locationIssue: (typeof shiftAttendances.$inferSelect)["locationIssue"];
  distanceM: number | null;
  scheduledTime: string | null;
  offMinutes: number;
};

export type AttendancePerson = {
  key: string;
  shiftId: string;
  openedAt: string;
  staffName: string;
  branchName: string;
  /** Masih jaga, jadi absen pulang memang belum ada. */
  isActive: boolean;
  in: AttendanceRecord | null;
  out: AttendanceRecord | null;
};

/** Waktu absen pertama; hari sebelum itu absen memang belum dipakai. */
export async function getFirstAttendanceAt() {
  const [row] = await db
    .select({ recordedAt: shiftAttendances.recordedAt })
    .from(shiftAttendances)
    .orderBy(asc(shiftAttendances.recordedAt))
    .limit(1);
  return row?.recordedAt ?? null;
}

/** Usulan titik untuk cabang aktif yang belum punya: absen pertama berlokasi. */
export async function listBranchPointProposals() {
  const rows = await db
    .selectDistinctOn([branches.id], {
      attendanceId: shiftAttendances.id,
      branchName: branches.name,
      staffName: users.name,
      recordedAt: shiftAttendances.recordedAt,
      photoKey: shiftAttendances.photoKey,
      latitude: shiftAttendances.latitude,
      longitude: shiftAttendances.longitude,
      accuracyM: shiftAttendances.accuracyM,
    })
    .from(shiftAttendances)
    .innerJoin(shifts, eq(shifts.id, shiftAttendances.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .innerJoin(users, eq(users.id, shiftAttendances.staffId))
    .where(
      and(
        eq(branches.isActive, true),
        isNull(branches.latitude),
        isNotNull(shiftAttendances.latitude),
      ),
    )
    .orderBy(branches.id, asc(shiftAttendances.recordedAt));
  return rows
    .map((row) => ({
      ...row,
      latitude: row.latitude!,
      longitude: row.longitude!,
      recordedAt: row.recordedAt.toISOString(),
    }))
    .sort((a, b) => a.branchName.localeCompare(b.branchName));
}
