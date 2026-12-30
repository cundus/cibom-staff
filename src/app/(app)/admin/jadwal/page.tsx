import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { scheduleDateKey } from "@/lib/schedule";
import { getBranchOptions } from "@/queries/branches";
import { listCurrentSchedules, listScheduleForDate } from "@/queries/schedules";
import { getJoinableStaffOptions } from "@/queries/users";
import { ScheduleBoard } from "./schedule-board";

export const metadata: Metadata = {
  title: "Jadwal cabang",
};

function validDateKey(value: string | string[] | undefined) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00+07:00`);
  return !Number.isNaN(date.getTime()) && jakartaDateKey(date) === value
    ? value
    : null;
}

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requirePermission("schedule:manage");
  const today = jakartaDateKey();
  // Malam hari langsung menampilkan besok, saat pengganti masih bisa dicari.
  const dateKey = validDateKey((await searchParams).tanggal) ?? scheduleDateKey();
  const [people, entries, branches, staff] = await Promise.all([
    listScheduleForDate(dateKey),
    listCurrentSchedules(today),
    getBranchOptions(),
    getJoinableStaffOptions(),
  ]);
  return (
    <ScheduleBoard
      dateKey={dateKey}
      today={today}
      people={people}
      entries={entries}
      branches={branches.map(
        ({ id, name, openTime, closeTime, lateToleranceMin }) => ({
          id,
          name,
          openTime,
          closeTime,
          lateToleranceMin,
        }),
      )}
      staff={staff.map(({ id, name }) => ({ id, name }))}
    />
  );
}
