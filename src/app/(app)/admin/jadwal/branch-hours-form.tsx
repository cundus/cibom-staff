"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import {
  formatClock,
  LATE_TOLERANCE_OPTIONS,
  lateLimit,
} from "@/lib/attendance";
import { apiRequest } from "@/lib/client-api";
import type { Option } from "./schedule-form";

export type BranchHours = Option & {
  openTime: string | null;
  closeTime: string | null;
  lateToleranceMin: number;
};

export function BranchHoursForm({
  branch,
  onSaved,
}: {
  branch: BranchHours;
  onSaved: (message: string) => void;
}) {
  const [openTime, setOpenTime] = useState(branch.openTime ?? "");
  const [closeTime, setCloseTime] = useState(branch.closeTime ?? "");
  const [tolerance, setTolerance] = useState(branch.lateToleranceMin);
  const [forAll, setForAll] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (saving) return;
    if (Boolean(openTime) !== Boolean(closeTime)) {
      return setError("Isi jam buka dan jam tutup, atau kosongkan keduanya.");
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(`/api/admin/branches/${branch.id}/hours`, {
      method: "PATCH",
      json: {
        hours: openTime ? { openTime, closeTime } : null,
        lateToleranceMin: tolerance,
        toleranceForAll: forAll,
      },
    });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onSaved("Jam operasional tersimpan.");
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <Field label="Jam buka" htmlFor="hours-open">
          <Input
            id="hours-open"
            type="time"
            value={openTime}
            onChange={(event) => setOpenTime(event.target.value)}
          />
        </Field>
        <Field label="Jam tutup" htmlFor="hours-close">
          <Input
            id="hours-close"
            type="time"
            value={closeTime}
            onChange={(event) => setCloseTime(event.target.value)}
          />
        </Field>
      </div>
      <Field
        label="Toleransi terlambat"
        htmlFor="hours-tolerance"
        hint={
          openTime
            ? `Absen masuk setelah ${formatClock(lateLimit(openTime, tolerance))} ditandai terlambat.`
            : undefined
        }
      >
        <Select
          id="hours-tolerance"
          value={tolerance}
          onChange={(event) => setTolerance(Number(event.target.value))}
        >
          {LATE_TOLERANCE_OPTIONS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? "Tanpa toleransi" : `${minutes} menit`}
            </option>
          ))}
        </Select>
      </Field>
      <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={forAll}
          onChange={(event) => setForAll(event.target.checked)}
          className="size-5 shrink-0 accent-brand"
        />
        Pakai toleransi ini untuk semua cabang
      </label>
      {error ? (
        <p role="alert" className="field-error">
          {error}
        </p>
      ) : null}
      <Button
        size="lg"
        className="w-full"
        loading={saving}
        onClick={() => void save()}
      >
        Simpan jam
      </Button>
    </div>
  );
}
