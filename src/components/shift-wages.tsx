"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";
import type { ExtraWagePerson, ShiftWage } from "@/queries/wages";

type Target = { personId: string | null; staffId: string | null; name: string };

const keyOf = (person: Target) => person.personId ?? person.staffId ?? "";

/** Uang harian per nama: nominalnya dari tarif owner, staff cukup menandai. */
export function ShiftWages({
  shiftId,
  wages,
  extraPeople,
  refreshing,
  onChanged,
}: {
  shiftId: string;
  wages: ShiftWage[];
  extraPeople: ExtraWagePerson[];
  refreshing: boolean;
  onChanged: () => void;
}) {
  /** Orang yang sedang diisi nominal lain dari tarifnya. */
  const [custom, setCustom] = useState<string | null>(null);
  const [amount, setAmount] = useState(0);
  const [reason, setReason] = useState("");
  const [extra, setExtra] = useState("");
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<{ key: string; text: string } | null>(null);
  const busy = saving !== null || refreshing;

  function openCustom(key: string) {
    setCustom(key);
    setAmount(0);
    setReason("");
    setError(null);
  }

  async function send(
    person: Target,
    body: { taken: boolean; amount?: number; reason?: string },
  ) {
    // Ketukan ganda yang lolos tetap aman: server hanya mencatat sekali.
    if (busy) return;
    const key = keyOf(person);
    setSaving(key);
    setError(null);
    const result = await apiRequest<{ amount: number | null }>(
      `/api/shifts/${shiftId}/wages`,
      {
        method: "POST",
        json: {
          ...(person.personId
            ? { personId: person.personId }
            : { staffId: person.staffId }),
          ...body,
        },
      },
    );
    setSaving(null);
    if (!result.ok) {
      setError({ key, text: result.error });
      // Tarif belum ada: langsung bukakan isian nominalnya.
      if (result.fields?.amount && custom !== key) {
        setCustom(key);
        setAmount(0);
        setReason("");
      }
      return;
    }
    setCustom(null);
    setExtra("");
    toast.success(
      result.data.amount === null
        ? `Uang harian ${person.name} tidak diambil.`
        : `Uang harian ${person.name} ${formatRupiah(result.data.amount)} tercatat.`,
    );
    onChanged();
  }

  function customForm(person: Target, rate: number | null) {
    const key = keyOf(person);
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send(person, { taken: true, amount, reason });
        }}
        className="mt-3 space-y-3 rounded-xl bg-canvas p-3"
      >
        <Field
          label="Uang yang diambil"
          htmlFor={`wage-amount-${key}`}
          required
          hint={rate ? `Biasanya ${formatRupiah(rate)}.` : undefined}
        >
          <MoneyInput
            id={`wage-amount-${key}`}
            value={amount}
            onValueChange={setAmount}
            disabled={busy}
          />
        </Field>
        <Field
          label={rate ? "Kenapa berbeda?" : "Keterangan"}
          htmlFor={`wage-reason-${key}`}
          required
          hint="Bonus jangan digabung di sini. Catat di pengeluaran, kategori Bonus."
        >
          <Input
            id={`wage-reason-${key}`}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            maxLength={200}
            disabled={busy}
            placeholder="mis. kerja setengah hari"
          />
        </Field>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => {
              setCustom(null);
              setError(null);
            }}
          >
            Tutup
          </Button>
          <Button
            type="submit"
            className="flex-1"
            loading={saving === key}
            disabled={busy || amount <= 0 || reason.trim().length < 5}
          >
            Simpan {amount > 0 ? formatRupiah(amount) : ""}
          </Button>
        </div>
      </form>
    );
  }

  const errorText = (key: string) =>
    error?.key === key ? (
      <p role="alert" className="field-error mt-2">
        {error.text}
      </p>
    ) : null;

  const chosen = extraPeople.find((person) => keyOf(person) === extra);

  return (
    <section className="card p-4 sm:p-5" aria-busy={busy}>
      <h2 className="font-display text-base font-bold text-ink">Uang harian</h2>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Tandai tiap nama. Uangnya otomatis mengurangi isi laci.
      </p>
      {wages.length > 0 ? (
        <ul className="mt-2 divide-y divide-line/70">
          {wages.map((person) => {
            const key = keyOf(person);
            return (
              <li key={key} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold break-words text-ink">
                      {person.name}
                    </p>
                    {person.status === "TAKEN" ? (
                      <p className="mt-0.5 flex items-center gap-1 text-sm font-semibold text-leaf">
                        <Check className="size-4 shrink-0" />
                        {person.otherBranch
                          ? `Sudah diambil di ${person.otherBranch}`
                          : "Sudah diambil"}
                      </p>
                    ) : person.status === "SKIPPED" ? (
                      <p className="mt-0.5 text-sm text-muted-foreground">
                        Tidak diambil
                        {person.otherBranch ? ` (${person.otherBranch})` : ""}
                      </p>
                    ) : person.rate === null ? (
                      <p className="mt-0.5 text-sm text-[#8a6107]">
                        Tarif belum diatur owner
                      </p>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-sm font-bold text-ink">
                    {person.status === "TAKEN"
                      ? formatRupiah(person.amount ?? 0)
                      : person.status === "NONE" && person.rate !== null
                        ? formatRupiah(person.rate)
                        : ""}
                  </span>
                </div>
                {person.status !== "TAKEN" && custom !== key ? (
                  <>
                    <div className="mt-2.5 grid grid-cols-2 gap-2">
                      <Button
                        variant={person.status === "NONE" ? "primary" : "secondary"}
                        disabled={busy}
                        loading={saving === key}
                        onClick={() =>
                          person.rate === null
                            ? openCustom(key)
                            : void send(person, { taken: true })
                        }
                      >
                        Sudah diambil
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={busy || person.status === "SKIPPED"}
                        onClick={() => void send(person, { taken: false })}
                      >
                        Tidak diambil
                      </Button>
                    </div>
                    {person.rate !== null ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openCustom(key)}
                        className="mt-1 min-h-11 text-sm font-semibold text-brand hover:underline"
                      >
                        Nominalnya berbeda
                      </button>
                    ) : null}
                  </>
                ) : null}
                {person.status !== "TAKEN" && custom === key
                  ? customForm(person, person.rate)
                  : null}
                {errorText(key)}
              </li>
            );
          })}
        </ul>
      ) : null}

      {extraPeople.length > 0 ? (
        <div className="mt-2 border-t border-line/70 pt-3">
          <Field label="Ada orang lain yang dibayar?" htmlFor="wage-extra" optional>
            <div className="flex gap-2">
              <select
                id="wage-extra"
                value={extra}
                disabled={busy}
                onChange={(event) => {
                  setExtra(event.target.value);
                  setCustom(null);
                  setError(null);
                }}
                className="input-base h-11 min-w-0 flex-1 rounded-xl pr-8 text-base sm:text-sm"
              >
                <option value="">Pilih nama</option>
                {extraPeople.map((person) => (
                  <option key={keyOf(person)} value={keyOf(person)}>
                    {person.name}
                  </option>
                ))}
              </select>
              <Button
                disabled={busy || !chosen || custom === extra}
                loading={saving !== null && saving === extra}
                onClick={() => chosen && void send(chosen, { taken: true })}
              >
                Catat
              </Button>
            </div>
          </Field>
          {chosen && custom === extra ? customForm(chosen, null) : null}
          {extra ? errorText(extra) : null}
        </div>
      ) : null}
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        Salah tandai? Batalkan dari daftar pengeluaran di bawah, lalu tandai lagi.
      </p>
    </section>
  );
}
