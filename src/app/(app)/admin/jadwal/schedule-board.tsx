"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Clock, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { formatClock, lateLimit } from "@/lib/attendance";
import { formatLongDate } from "@/lib/format";
import { addDays } from "@/lib/report-filters";
import type { ScheduleEntry, SchedulePerson } from "@/queries/schedules";
import { BranchHoursForm, type BranchHours } from "./branch-hours-form";
import { shortDay, ScheduleForm, type Option } from "./schedule-form";

type Props = {
  dateKey: string;
  today: string;
  people: SchedulePerson[];
  entries: ScheduleEntry[];
  branches: BranchHours[];
  staff: Option[];
};

type Dialog = { person?: SchedulePerson; staffId?: string; branchId?: string };

export function ScheduleBoard({
  dateKey,
  today,
  people,
  entries,
  branches,
  staff,
}: Props) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [hoursOf, setHoursOf] = useState<BranchHours | null>(null);

  const branchIds = new Set(branches.map((branch) => branch.id));
  const at = (branchId: string) =>
    people.filter((person) => person.branchId === branchId);
  const covered = (branchId: string) =>
    at(branchId).some((person) => !person.isTraining);
  const sorted = [...branches].sort(
    (a, b) => Number(covered(a.id)) - Number(covered(b.id)),
  );
  const empty = branches.filter((branch) => !covered(branch.id));
  const off = people.filter((person) => person.branchId === null);
  const closedBranch = people.filter(
    (person) => person.branchId !== null && !branchIds.has(person.branchId),
  );
  const scheduledIds = new Set(people.map((person) => person.staffId));
  const unscheduled = staff.filter((person) => !scheduledIds.has(person.id));

  const dayHref = (offset: number) =>
    `/admin/jadwal?tanggal=${addDays(dateKey, offset)}`;
  const arrowClass = buttonClass({ variant: "secondary", className: "px-3" });
  const dayWord =
    dateKey === today
      ? "Hari ini"
      : dateKey === addDays(today, 1)
        ? "Besok"
        : null;

  function saved(message: string) {
    toast.success(message);
    setDialog(null);
    setHoursOf(null);
    router.refresh();
  }

  function personRow(person: SchedulePerson) {
    return (
      <li key={person.id}>
        <button
          type="button"
          onClick={() => setDialog({ person })}
          className="flex min-h-11 w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-xl px-2 py-1.5 text-left transition hover:bg-[#fffaf3]"
        >
          <span className="text-sm font-semibold text-ink">
            {person.personName}
          </span>
          {person.isTraining ? <Badge tone="brand">Training</Badge> : null}
          {!person.staffId ? (
            <Badge tone="outline">Belum pakai aplikasi</Badge>
          ) : null}
          {person.isSudden ? (
            <Badge tone="warning">Pindah mendadak</Badge>
          ) : person.endDate && person.branchId ? (
            <Badge>
              {person.endDate === dateKey
                ? "Sementara"
                : `Sampai ${shortDay(person.endDate)}`}
            </Badge>
          ) : null}
          {person.note ? (
            <span className="basis-full text-xs text-muted-foreground">
              {person.note}
            </span>
          ) : null}
        </button>
      </li>
    );
  }

  return (
    <div className="space-y-5 animate-fade-up">
      <PageHeader
        title="Jadwal cabang"
        description="Atur cabang tetap sekali saja, lalu catat bila ada yang libur atau pindah. Jadwal tidak menahan shift."
        actions={
          <Button
            size="lg"
            className="w-full sm:w-auto"
            onClick={() => setDialog({})}
          >
            <Plus className="size-4" />
            Atur jadwal
          </Button>
        }
      />

      <section className="card space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <Link
            href={dayHref(-1)}
            aria-label="Hari sebelumnya"
            className={arrowClass}
          >
            <ChevronLeft className="size-4" />
          </Link>
          <div className="text-center">
            <h2 className="font-display text-base font-bold text-ink">
              {dayWord ? `${dayWord}, ` : ""}
              {formatLongDate(`${dateKey}T12:00:00+07:00`)}
            </h2>
            <p className="text-xs text-muted-foreground">
              {branches.length - empty.length} dari {branches.length} cabang ada
              penjaganya
            </p>
          </div>
          <Link
            href={dayHref(1)}
            aria-label="Hari berikutnya"
            className={arrowClass}
          >
            <ChevronRight className="size-4" />
          </Link>
        </div>
        <Input
          type="date"
          value={dateKey}
          aria-label="Pilih tanggal"
          className="mx-auto block w-44"
          onChange={(event) => {
            if (event.target.value) {
              router.push(`/admin/jadwal?tanggal=${event.target.value}`);
            }
          }}
        />
      </section>

      {empty.length > 0 && empty.length < branches.length ? (
        <p className="flex items-start gap-2 rounded-xl border border-sun/40 bg-sun-soft px-3.5 py-3 text-sm leading-relaxed text-ink">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            Belum ada penjaga: {empty.map((branch) => branch.name).join(", ")}.
          </span>
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
        {sorted.map((branch) => (
          <article key={branch.id} className="card min-w-0 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="min-w-0 truncate font-display text-base font-bold text-ink">
                {branch.name}
              </h3>
              <Button
                variant="ghost"
                size="sm"
                className="min-h-11 shrink-0"
                aria-label={`Tambah orang di ${branch.name}`}
                onClick={() => setDialog({ branchId: branch.id })}
              >
                <Plus className="size-4" />
                Tambah
              </Button>
            </div>
            <button
              type="button"
              onClick={() => setHoursOf(branch)}
              aria-label={`Ubah jam operasional ${branch.name}`}
              className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-2 rounded-xl px-2 py-1.5 text-left text-sm transition hover:bg-[#fffaf3]"
            >
              <Clock className="size-4 shrink-0 text-muted-foreground" />
              {branch.openTime && branch.closeTime ? (
                <span>
                  <span className="font-semibold text-ink">
                    {formatClock(branch.openTime)} sampai{" "}
                    {formatClock(branch.closeTime)}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {branch.lateToleranceMin > 0
                      ? `Toleransi ${branch.lateToleranceMin} menit, terlambat setelah ${formatClock(lateLimit(branch.openTime, branch.lateToleranceMin))}`
                      : `Tanpa toleransi, terlambat setelah ${formatClock(branch.openTime)}`}
                  </span>
                </span>
              ) : (
                <span className="font-semibold text-[#8a6107]">
                  Jam operasional belum diisi
                </span>
              )}
            </button>
            <ul className="-mx-2 mt-1">{at(branch.id).map(personRow)}</ul>
            {!covered(branch.id) ? (
              <p className="mt-1 text-sm font-semibold text-berry">
                Belum ada penjaga
              </p>
            ) : null}
          </article>
        ))}
      </div>

      {off.length > 0 ? (
        <section className="card p-4">
          <h2 className="font-display text-base font-bold text-ink">Libur</h2>
          <ul className="-mx-2 mt-1">{off.map(personRow)}</ul>
        </section>
      ) : null}
      {closedBranch.length > 0 ? (
        <section className="card p-4">
          <h2 className="font-display text-base font-bold text-ink">
            Cabangnya sudah nonaktif
          </h2>
          <ul className="-mx-2 mt-1">{closedBranch.map(personRow)}</ul>
        </section>
      ) : null}
      {unscheduled.length > 0 ? (
        <section className="card p-4">
          <h2 className="font-display text-base font-bold text-ink">
            Belum dijadwalkan
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Bisa dipakai sebagai pengganti. Tekan namanya untuk memilih cabang.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {unscheduled.map((person) => (
              <Button
                key={person.id}
                variant="secondary"
                onClick={() => setDialog({ staffId: person.id })}
              >
                {person.name}
              </Button>
            ))}
          </div>
        </section>
      ) : null}

      <Modal
        open={dialog !== null}
        onClose={() => setDialog(null)}
        title={dialog?.person ? dialog.person.personName : "Atur jadwal"}
        size="lg"
      >
        {dialog ? (
          <ScheduleForm
            dateKey={dateKey}
            person={dialog.person}
            initialStaffId={dialog.staffId}
            initialBranchId={dialog.branchId}
            entries={entries.filter(
              (entry) => entry.personKey === dialog.person?.personKey,
            )}
            branches={branches}
            staff={staff}
            onSaved={saved}
          />
        ) : null}
      </Modal>
      <Modal
        open={hoursOf !== null}
        onClose={() => setHoursOf(null)}
        title={hoursOf ? `Jam ${hoursOf.name}` : "Jam operasional"}
        description="Berlaku setiap hari, untuk absen berikutnya."
      >
        {hoursOf ? (
          <BranchHoursForm branch={hoursOf} onSaved={saved} />
        ) : null}
      </Modal>
    </div>
  );
}
