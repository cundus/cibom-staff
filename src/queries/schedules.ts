import { and, asc, eq, gte, isNull, or, sql, type SQL } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import { branches, branchSchedules, users } from "@/db/schema";

/** Satu orang = satu akun, atau satu nama ketikan tanpa membedakan huruf besar. */
export const schedulePersonKey = sql<string>`coalesce(${branchSchedules.staffId}::text, lower(${branchSchedules.personName}))`;

/**
 * Jadwal yang berlaku per orang pada satu tanggal. Perubahan sementara menang
 * atas cabang tetap (yang terakhir dibuat berlaku); di antara cabang tetap
 * berlaku yang tanggal mulainya paling baru.
 */
function effectiveSchedules(executor: DbExecutor, dateKey: string, person?: SQL) {
  return executor
    .selectDistinctOn([schedulePersonKey], {
      id: branchSchedules.id,
      personKey: schedulePersonKey,
      staffId: branchSchedules.staffId,
      personName: sql<string>`coalesce(${users.name}, ${branchSchedules.personName})`,
      branchId: branchSchedules.branchId,
      branchName: branches.name,
      branchActive: branches.isActive,
      isTraining: branchSchedules.isTraining,
      startDate: branchSchedules.startDate,
      endDate: branchSchedules.endDate,
      note: branchSchedules.note,
      isSudden: branchSchedules.isSudden,
    })
    .from(branchSchedules)
    .leftJoin(users, eq(users.id, branchSchedules.staffId))
    .leftJoin(branches, eq(branches.id, branchSchedules.branchId))
    .where(
      and(
        sql`${branchSchedules.startDate} <= ${dateKey}`,
        or(isNull(branchSchedules.endDate), gte(branchSchedules.endDate, dateKey)),
        or(
          isNull(branchSchedules.staffId),
          and(eq(users.isActive, true), eq(users.role, "STAFF_PENJUALAN")),
        ),
        person,
      ),
    )
    .orderBy(
      schedulePersonKey,
      sql`${branchSchedules.endDate} is null`,
      sql`case when ${branchSchedules.endDate} is not null then ${branchSchedules.createdAt} end desc`,
      sql`${branchSchedules.startDate} desc`,
      sql`${branchSchedules.createdAt} desc`,
    );
}

export async function listScheduleForDate(dateKey: string) {
  const rows = await effectiveSchedules(db, dateKey);
  return rows.sort(
    (a, b) =>
      Number(a.isTraining) - Number(b.isTraining) ||
      a.personName.localeCompare(b.personName, "id"),
  );
}

export type SchedulePerson = Awaited<
  ReturnType<typeof listScheduleForDate>
>[number];

/** Jadwal satu staff pada tanggal itu; `null` bila belum dijadwalkan. */
export async function getStaffSchedule(
  staffId: string,
  dateKey: string,
  executor: DbExecutor = db,
) {
  const [row] = await effectiveSchedules(
    executor,
    dateKey,
    eq(branchSchedules.staffId, staffId),
  );
  return row ?? null;
}

/** Semua catatan yang masih atau akan berlaku, untuk rincian per orang. */
export async function listCurrentSchedules(todayKey: string) {
  return db
    .select({
      id: branchSchedules.id,
      personKey: schedulePersonKey,
      branchName: branches.name,
      isTraining: branchSchedules.isTraining,
      startDate: branchSchedules.startDate,
      endDate: branchSchedules.endDate,
      note: branchSchedules.note,
      isSudden: branchSchedules.isSudden,
    })
    .from(branchSchedules)
    .leftJoin(branches, eq(branches.id, branchSchedules.branchId))
    .where(
      or(isNull(branchSchedules.endDate), gte(branchSchedules.endDate, todayKey)),
    )
    .orderBy(
      sql`${branchSchedules.endDate} is not null`,
      asc(branchSchedules.startDate),
      asc(branchSchedules.createdAt),
    );
}

export type ScheduleEntry = Awaited<
  ReturnType<typeof listCurrentSchedules>
>[number];
