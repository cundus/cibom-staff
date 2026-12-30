"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { apiRequest } from "@/lib/client-api";
import { formatDate } from "@/lib/format";
import type { ScheduleEntry, SchedulePerson } from "@/queries/schedules";

export type Option = { id: string; name: string };

const OFF = "LIBUR";

export const shortDay = (dateKey: string) =>
  formatDate(`${dateKey}T12:00:00+07:00`, { year: undefined });

function entryText(entry: ScheduleEntry) {
  const place = entry.branchName ?? "Libur";
  if (!entry.endDate) {
    return `${place}, tetap sejak ${shortDay(entry.startDate)}`;
  }
  return entry.startDate === entry.endDate
    ? `${place}, ${shortDay(entry.startDate)} saja`
    : `${place}, ${shortDay(entry.startDate)} sampai ${shortDay(entry.endDate)}`;
}

type Props = {
  dateKey: string;
  /** Orang yang jadwalnya diubah; kosong untuk menambah orang. */
  person?: SchedulePerson;
  initialStaffId?: string;
  initialBranchId?: string;
  entries: ScheduleEntry[];
  branches: Option[];
  staff: Option[];
  onSaved: (message: string) => void;
};

export function ScheduleForm({
  dateKey,
  person,
  initialStaffId,
  initialBranchId,
  entries,
  branches,
  staff,
  onSaved,
}: Props) {
  const [staffId, setStaffId] = useState(
    person?.staffId ?? initialStaffId ?? "",
  );
  const [personName, setPersonName] = useState(
    person && !person.staffId ? person.personName : "",
  );
  const [branchId, setBranchId] = useState(
    initialBranchId ??
      branches.find((branch) => branch.id === person?.branchId)?.id ??
      "",
  );
  // Mengubah orang yang sudah terjadwal biasanya hanya untuk hari itu.
  const [permanent, setPermanent] = useState(!person);
  const [startDate, setStartDate] = useState(dateKey);
  const [endDate, setEndDate] = useState(dateKey);
  const [isTraining, setIsTraining] = useState(person?.isTraining ?? false);
  const [note, setNote] = useState("");
  const [linkId, setLinkId] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const off = branchId === OFF;
  const temporary = off || !permanent;

  async function run(
    key: string,
    path: string,
    method: "POST" | "DELETE",
    json: unknown,
    message: string,
  ) {
    if (busy) return;
    setBusy(key);
    setError(null);
    const result = await apiRequest(path, { method, json });
    setBusy(null);
    if (!result.ok) return setError(result.error);
    onSaved(message);
  }

  function save() {
    const name = personName.trim();
    if (!staffId && !name) {
      return setError("Pilih akun atau ketik nama karyawannya.");
    }
    if (!branchId) return setError("Pilih cabangnya.");
    if (!startDate || (temporary && !endDate)) {
      return setError("Isi tanggalnya.");
    }
    return run(
      "save",
      "/api/admin/schedules",
      "POST",
      {
        ...(staffId ? { staffId } : { personName: name }),
        branchId: off ? null : branchId,
        startDate,
        endDate: temporary ? endDate : null,
        isTraining: !off && isTraining,
        note: note.trim() || undefined,
      },
      "Jadwal tersimpan.",
    );
  }

  return (
    <div className="space-y-4">
      {person ? null : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Pilih dari akun" htmlFor="schedule-staff">
            <Select
              id="schedule-staff"
              value={staffId}
              onChange={(event) => {
                setStaffId(event.target.value);
                if (event.target.value) setPersonName("");
              }}
            >
              <option value="">Pilih karyawan…</option>
              {staff.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Atau ketik nama"
            htmlFor="schedule-name"
            hint="Untuk yang belum pakai aplikasi."
          >
            <Input
              id="schedule-name"
              value={personName}
              maxLength={60}
              autoComplete="off"
              onChange={(event) => {
                setPersonName(event.target.value);
                if (event.target.value) setStaffId("");
              }}
            />
          </Field>
        </div>
      )}

      {entries.length > 0 ? (
        <div>
          <p className="field-label">Jadwal yang tersimpan</p>
          <ul className="divide-y divide-line/70 rounded-xl border border-line px-3.5">
            {entries.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center justify-between gap-3 py-2 text-sm text-ink"
              >
                <span className="min-w-0">
                  {entryText(entry)}
                  {entry.isTraining ? " (training)" : ""}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-11 shrink-0"
                  loading={busy === entry.id}
                  disabled={busy !== null}
                  onClick={() =>
                    run(
                      entry.id,
                      `/api/admin/schedules/${entry.id}`,
                      "DELETE",
                      undefined,
                      "Jadwal dihapus.",
                    )
                  }
                >
                  Hapus
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <Field
        label={person ? "Ubah ke" : "Cabang"}
        htmlFor="schedule-branch"
        required
      >
        <Select
          id="schedule-branch"
          value={branchId}
          onChange={(event) => setBranchId(event.target.value)}
        >
          <option value="">Pilih cabang…</option>
          <option value={OFF}>Libur / tidak masuk</option>
          {branches.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </Select>
      </Field>

      {off ? null : (
        <fieldset>
          <legend className="field-label">Berlaku</legend>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: true, label: "Tetap" },
              { value: false, label: "Sementara" },
            ].map((option) => (
              <label
                key={option.label}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-line bg-white px-3.5 text-sm font-semibold text-ink has-checked:border-brand has-checked:bg-brand-soft"
              >
                <input
                  type="radio"
                  name="schedule-kind"
                  checked={permanent === option.value}
                  onChange={() => setPermanent(option.value)}
                  className="size-4 accent-brand"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-2.5">
        <Field
          label={temporary ? "Dari tanggal" : "Mulai tanggal"}
          htmlFor="schedule-start"
        >
          <Input
            id="schedule-start"
            type="date"
            value={startDate}
            onChange={(event) => {
              setStartDate(event.target.value);
              if (event.target.value > endDate) setEndDate(event.target.value);
            }}
          />
        </Field>
        {temporary ? (
          <Field label="Sampai tanggal" htmlFor="schedule-end">
            <Input
              id="schedule-end"
              type="date"
              value={endDate}
              min={startDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </Field>
        ) : null}
      </div>

      {off ? null : (
        <label className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3 text-sm leading-relaxed text-ink">
          <input
            type="checkbox"
            checked={isTraining}
            onChange={(event) => setIsTraining(event.target.checked)}
            className="mt-0.5 size-5 shrink-0 accent-brand"
          />
          <span>
            <b>Training.</b> Ikut absen, tetapi tidak menanggung selisih kas dan
            tidak dihitung sebagai penjaga cabang.
          </span>
        </label>
      )}
      <Field label="Catatan" htmlFor="schedule-note" optional>
        <Input
          id="schedule-note"
          value={note}
          maxLength={300}
          onChange={(event) => setNote(event.target.value)}
        />
      </Field>

      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-sm text-berry"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}
      <Button
        size="lg"
        className="w-full"
        loading={busy === "save"}
        disabled={busy !== null}
        onClick={save}
      >
        Simpan jadwal
      </Button>

      {person && !person.staffId ? (
        <div className="space-y-2 border-t border-dashed border-line pt-4">
          <Field
            label="Sudah punya akun?"
            htmlFor="schedule-link"
            hint="Semua jadwal nama ini pindah ke akun yang dipilih."
          >
            <Select
              id="schedule-link"
              value={linkId}
              onChange={(event) => setLinkId(event.target.value)}
            >
              <option value="">Pilih akunnya…</option>
              {staff.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button
            variant="secondary"
            className="w-full"
            loading={busy === "link"}
            disabled={!linkId || busy !== null}
            onClick={() =>
              run(
                "link",
                "/api/admin/schedules/link",
                "POST",
                { personName: person.personName, staffId: linkId },
                "Nama sudah ditautkan ke akun.",
              )
            }
          >
            Tautkan ke akun
          </Button>
        </div>
      ) : null}
    </div>
  );
}
