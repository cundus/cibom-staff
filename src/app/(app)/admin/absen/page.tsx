import type { Metadata } from "next";
import Link from "next/link";
import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import { AttendanceTable, mapHref } from "@/components/attendance-table";
import { BranchPointButton } from "@/components/branch-point-button";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { attendanceFlags, formatDistance } from "@/lib/attendance";
import { requirePermission } from "@/lib/auth";
import { formatDateTime, formatLongDate, jakartaDateKey } from "@/lib/format";
import { hasPermission } from "@/lib/permissions";
import { isUuid } from "@/lib/validation";
import {
  getAllBranchOptions,
  getFirstAttendanceAt,
  listBranchPointProposals,
  listShiftAttendance,
} from "@/queries";

export const metadata: Metadata = {
  title: "Absen staff",
};

function validDateKey(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T12:00:00+07:00`);
  return !Number.isNaN(date.getTime()) && jakartaDateKey(date) === value
    ? value
    : null;
}

export default async function AttendanceAdminPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requirePermission("reports:view");
  const params = await searchParams;
  const one = (key: string) =>
    typeof params[key] === "string" ? params[key] : undefined;
  const today = jakartaDateKey();
  const dateKey = validDateKey(one("tanggal")) ?? today;
  const branchParam = one("branchId");
  const branchId = isUuid(branchParam) ? branchParam : undefined;
  const canSetPoint = hasPermission(
    user.role,
    "master:manage",
    user.permissions,
  );
  const [people, branches, proposals, firstAt] = await Promise.all([
    listShiftAttendance({ dateKey, branchId }),
    getAllBranchOptions(),
    canSetPoint ? listBranchPointProposals() : [],
    getFirstAttendanceAt(),
  ]);
  const inUse = firstAt !== null && dateKey >= jakartaDateKey(firstAt);
  const flagged = people.filter(
    (person) =>
      !person.in ||
      (!person.out && !person.isActive) ||
      [person.in, person.out].some(
        (record) => record && attendanceFlags(record).length > 0,
      ),
  ).length;

  const dayHref = (offset: number) => {
    const date = new Date(`${dateKey}T12:00:00+07:00`);
    date.setUTCDate(date.getUTCDate() + offset);
    const query = new URLSearchParams({ tanggal: jakartaDateKey(date) });
    if (branchId) query.set("branchId", branchId);
    return `/admin/absen?${query}`;
  };
  const arrowClass = buttonClass({ variant: "secondary", className: "px-3" });

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div>
        <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
          Absen staff
        </h1>
        <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
          Foto dan lokasi tiap orang saat mulai dan selesai jaga. Tanda kuning
          atau merah perlu dicek; shift tetap berjalan seperti biasa.
        </p>
      </div>

      {proposals.length > 0 ? (
        <section className="card overflow-hidden">
          <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
            <h2 className="font-display text-base font-bold text-ink">
              Titik cabang perlu disetujui
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
              Diusulkan dari absen pertama di cabang itu. Cek foto dan petanya
              sebelum menyetujui.
            </p>
          </div>
          <div className="divide-y divide-line/70">
            {proposals.map((proposal) => (
              <div
                key={proposal.attendanceId}
                className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5"
              >
                <ProofThumbnail
                  photoKey={proposal.photoKey}
                  label={`Foto absen ${proposal.staffName}`}
                />
                <div className="min-w-0 flex-1 basis-48">
                  <p className="text-sm font-bold text-ink">
                    {proposal.branchName}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {proposal.staffName}, {formatDateTime(proposal.recordedAt)}
                    {proposal.accuracyM !== null
                      ? `, ketelitian GPS ±${formatDistance(proposal.accuracyM)}`
                      : ""}
                  </p>
                </div>
                <a
                  href={mapHref(proposal)}
                  target="_blank"
                  rel="noreferrer"
                  className={buttonClass({
                    variant: "ghost",
                    size: "sm",
                    className: "min-h-11 sm:min-h-9",
                  })}
                >
                  Lihat peta
                </a>
                <BranchPointButton
                  attendanceId={proposal.attendanceId}
                  branchName={proposal.branchName}
                  label="Setujui titik"
                />
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <section className="card overflow-hidden">
        <div className="space-y-3 border-b border-line/80 p-4 sm:px-5">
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
                {formatLongDate(`${dateKey}T12:00:00+07:00`)}
              </h2>
              {inUse && people.length > 0 ? (
                <p className="text-xs text-muted-foreground">
                  {people.length} orang jaga,{" "}
                  {flagged > 0 ? `${flagged} perlu dicek` : "semua lengkap"}
                </p>
              ) : null}
            </div>
            {dateKey < today ? (
              <Link
                href={dayHref(1)}
                aria-label="Hari berikutnya"
                className={arrowClass}
              >
                <ChevronRight className="size-4" />
              </Link>
            ) : (
              <span className="w-11" />
            )}
          </div>
          <form className="flex flex-wrap items-center gap-2">
            <Input
              key={dateKey}
              type="date"
              name="tanggal"
              defaultValue={dateKey}
              max={today}
              aria-label="Tanggal"
              className="w-40"
            />
            <div className="min-w-40 flex-1 sm:max-w-60">
              <Select
                name="branchId"
                defaultValue={branchId ?? ""}
                aria-label="Cabang"
              >
                <option value="">Semua cabang</option>
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" variant="secondary">
              Tampilkan
            </Button>
          </form>
        </div>
        {inUse && people.length > 0 ? (
          <AttendanceTable people={people} canSetPoint={canSetPoint} linkShift />
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Camera className="size-5" />}
              title={
                people.length > 0
                  ? "Absen belum dipakai di hari ini"
                  : "Tidak ada shift"
              }
              description={
                people.length > 0
                  ? "Catatan absen mulai ada sejak staff pertama kali absen."
                  : "Tidak ada shift yang dibuka pada tanggal dan cabang ini."
              }
            />
          </div>
        )}
      </section>
    </div>
  );
}
