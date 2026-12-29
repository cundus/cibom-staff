import Link from "next/link";
import { MapPin } from "lucide-react";
import { BranchPointButton } from "@/components/branch-point-button";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { Badge } from "@/components/ui/badge";
import {
  attendanceFlags,
  formatDistance,
  MAX_BRANCH_DISTANCE_M,
} from "@/lib/attendance";
import { formatTime } from "@/lib/format";
import type { AttendancePerson, AttendanceRecord } from "@/queries/attendance";

export function mapHref(point: { latitude: number; longitude: number }) {
  const at = `${point.latitude}/${point.longitude}`;
  return `https://www.openstreetmap.org/?mlat=${point.latitude}&mlon=${point.longitude}#map=18/${at}`;
}

function AttendanceCell({
  title,
  record,
  waiting,
  staffName,
  branchName,
  canSetPoint,
}: {
  title: "Masuk" | "Pulang";
  record: AttendanceRecord | null;
  /** Orangnya masih jaga, jadi absen pulang memang belum waktunya. */
  waiting: boolean;
  staffName: string;
  branchName: string;
  canSetPoint: boolean;
}) {
  if (!record) {
    return (
      <div className="rounded-xl bg-[#fffaf3] p-3">
        <p className="text-xs text-muted-foreground">{title}</p>
        <div className="mt-1.5">
          {waiting ? (
            <span className="text-sm text-muted-foreground">Masih jaga</span>
          ) : (
            <Badge tone="danger">Belum absen {title.toLowerCase()}</Badge>
          )}
        </div>
      </div>
    );
  }
  const flags = attendanceFlags(record);
  const isFar =
    record.distanceM !== null && record.distanceM > MAX_BRANCH_DISTANCE_M;
  return (
    <div className="flex items-start gap-3 rounded-xl bg-[#fffaf3] p-3">
      <ProofThumbnail
        photoKey={record.photoKey}
        label={`Foto absen ${title.toLowerCase()} ${staffName}`}
        size="md"
      />
      <div className="min-w-0 flex-1">
        <p className="text-xs text-muted-foreground">
          {title}
          {record.scheduledTime ? `, jadwal ${record.scheduledTime}` : ""}
        </p>
        <p className="font-display text-lg leading-tight font-bold text-ink">
          {formatTime(record.recordedAt)}
        </p>
        {flags.length > 0 ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {flags.map((flag) => (
              <Badge key={flag} tone="warning">
                {flag}
              </Badge>
            ))}
          </div>
        ) : null}
        {record.photoIssue ? (
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            Alasan tanpa foto: {record.photoIssue}
          </p>
        ) : null}
        {record.point ? (
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
            <a
              href={mapHref(record.point)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-ink underline underline-offset-2"
            >
              <MapPin className="size-3" />
              Lihat peta
            </a>
            {record.distanceM !== null
              ? ` · ${formatDistance(record.distanceM)} dari cabang`
              : " · titik cabang belum ada"}
            {record.accuracyM !== null
              ? ` · ketelitian GPS ±${formatDistance(record.accuracyM)}`
              : ""}
          </p>
        ) : null}
        {isFar && canSetPoint ? (
          <div className="mt-2">
            <BranchPointButton
              attendanceId={record.id}
              branchName={branchName}
              label="Cabang pindah ke sini"
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}

/** Absen masuk dan pulang tiap orang, untuk admin. */
export function AttendanceTable({
  people,
  canSetPoint,
  linkShift = false,
}: {
  people: AttendancePerson[];
  canSetPoint: boolean;
  linkShift?: boolean;
}) {
  return (
    <div className="divide-y divide-line/70">
      {people.map((person) => (
        <div key={person.key} className="px-4 py-4 sm:px-5">
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-ink">
                {person.staffName}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {person.branchName}, shift dibuka {formatTime(person.openedAt)}
              </p>
            </div>
            {linkShift ? (
              <Link
                href={`/shifts/${person.shiftId}`}
                className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-brand-dark"
              >
                Lihat shift
              </Link>
            ) : null}
          </div>
          <div className="grid gap-2.5 md:grid-cols-2">
            <AttendanceCell
              title="Masuk"
              record={person.in}
              waiting={false}
              staffName={person.staffName}
              branchName={person.branchName}
              canSetPoint={canSetPoint}
            />
            <AttendanceCell
              title="Pulang"
              record={person.out}
              waiting={person.isActive}
              staffName={person.staffName}
              branchName={person.branchName}
              canSetPoint={canSetPoint}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
