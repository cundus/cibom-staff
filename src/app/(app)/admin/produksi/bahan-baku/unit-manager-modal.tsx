"use client";

import { useState } from "react";
import { CirclePlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import type { MaterialUnitRow } from "@/queries/material-units";

/** Tempat menambah dan menonaktifkan pilihan satuan barang. */
export function UnitManagerModal({
  open,
  onClose,
  units,
  onChange,
}: {
  open: boolean;
  onClose: () => void;
  units: MaterialUnitRow[];
  onChange: (units: MaterialUnitRow[]) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy("new");
    setError(null);
    const result = await apiRequest<{ unit: MaterialUnitRow }>(
      "/api/admin/material-units",
      { method: "POST", json: { name } },
    );
    setBusy(null);
    if (!result.ok) {
      setError(result.fields?.name ?? result.error);
      return;
    }
    onChange(
      [...units, result.data.unit].sort((a, b) => a.name.localeCompare(b.name)),
    );
    setName("");
    toast.success(`Satuan ${result.data.unit.name} ditambahkan.`);
  }

  async function toggle(unit: MaterialUnitRow) {
    setBusy(unit.id);
    const result = await apiRequest<{ unit: MaterialUnitRow }>(
      `/api/admin/material-units/${unit.id}`,
      { method: "PATCH", json: { isActive: !unit.isActive } },
    );
    setBusy(null);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    onChange(
      units.map((item) => (item.id === unit.id ? result.data.unit : item)),
    );
  }

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="Kelola satuan"
      description="Satuan aktif muncul sebagai pilihan di data barang."
      size="sm"
    >
      <div className="space-y-4">
        <form onSubmit={add}>
          <Field
            label="Satuan baru"
            htmlFor="new-unit-name"
            error={error ?? undefined}
          >
            <div className="flex gap-2">
              <Input
                id="new-unit-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="mis. karung"
                maxLength={20}
              />
              <Button
                type="submit"
                loading={busy === "new"}
                disabled={!name.trim() || busy !== null}
              >
                <CirclePlus className="size-4" />
                Tambah
              </Button>
            </div>
          </Field>
        </form>

        <ul className="divide-y divide-line/70 rounded-xl border border-line">
          {units.map((unit) => (
            <li
              key={unit.id}
              className="flex items-center justify-between gap-3 px-3.5 py-2"
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                {unit.name}
                {unit.isActive ? null : <Badge tone="neutral">Nonaktif</Badge>}
              </span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy !== null}
                onClick={() => toggle(unit)}
              >
                {unit.isActive ? "Nonaktifkan" : "Aktifkan"}
              </Button>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
