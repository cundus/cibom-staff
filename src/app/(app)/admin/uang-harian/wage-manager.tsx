"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { PageHeader } from "@/components/ui/page-header";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatRupiah } from "@/lib/format";
import { addMonths, monthLabel } from "@/lib/period";
import type { WagePersonRow, WageReportRow } from "@/queries/wages";

const PATHNAME = "/admin/uang-harian";
const dayLabel = (key: string) => formatDate(`${key}T12:00:00+07:00`);

export function WageManager({
  people,
  report,
  month,
  today,
}: {
  people: WagePersonRow[];
  report: WageReportRow[];
  month: string;
  today: string;
}) {
  const [editing, setEditing] = useState<WagePersonRow | "new" | null>(null);
  const listed = people.filter((person) => person.isActive);
  const excluded = people.filter((person) => !person.isActive);
  const unset = listed.filter((person) => person.rates.length === 0);
  const monthlyTotal = listed.reduce(
    (sum, person) => sum + (person.current?.monthly ?? 0),
    0,
  );
  const takenTotal = report.reduce((sum, row) => sum + row.takenTotal, 0);

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Khusus owner"
        title="Uang harian & gaji"
        description="Atur uang harian tiap orang sekali. Saat tutup shift, nama dan nominalnya muncul sendiri, jadi staff tidak mengetik angka."
        actions={
          <Button onClick={() => setEditing("new")}>
            <UserPlus className="size-4" />
            Tambah nama tanpa akun
          </Button>
        }
      />

      {unset.length > 0 ? (
        <p className="rounded-2xl bg-sun-soft px-4 py-3 text-sm leading-relaxed text-[#8a6107]">
          <b>{unset.length} orang belum diatur.</b> Selama belum diatur, staff
          harus mengisi nominal dan alasannya sendiri.
        </p>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/80 p-4">
          <h2 className="font-display text-base font-bold text-ink">Daftar tarif</h2>
          <p className="text-sm text-muted-foreground">
            Gaji bulanan semua orang:{" "}
            <b className="text-ink">{formatRupiah(monthlyTotal)}</b>
          </p>
        </div>
        <ul className="divide-y divide-line/70">
          {listed.map((person) => {
            const next = person.rates.find((rate) => rate.startDate > today);
            return (
              <li key={person.personId ?? person.staffId}>
                <button
                  type="button"
                  onClick={() => setEditing(person)}
                  className="flex min-h-14 w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#fffaf3]"
                >
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold break-words text-ink">
                      {person.name}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {person.username ?? "Tanpa akun aplikasi"}
                      {next
                        ? ` · ${formatRupiah(next.daily)} mulai ${dayLabel(next.startDate)}`
                        : ""}
                    </span>
                  </span>
                  {person.current ? (
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-bold text-ink">
                        {formatRupiah(person.current.daily)}/hari
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {formatRupiah(person.current.monthly)}/bulan
                      </span>
                    </span>
                  ) : next ? null : (
                    <Badge tone="warning">Belum diatur</Badge>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {excluded.length > 0 ? (
          <details className="border-t border-line/70 px-4 py-2">
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-muted-foreground">
              Tidak masuk daftar ({excluded.length})
            </summary>
            <ul>
              {excluded.map((person) => (
                <li key={person.personId ?? person.staffId}>
                  <button
                    type="button"
                    onClick={() => setEditing(person)}
                    className="min-h-11 w-full text-left text-sm text-ink hover:underline"
                  >
                    {person.name}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/80 p-4">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Uang harian yang diambil
            </h2>
            <p className="text-sm text-muted-foreground">
              Total <b className="text-ink">{formatRupiah(takenTotal)}</b>
            </p>
          </div>
          <div className="flex items-center gap-1">
            <Link
              href={`${PATHNAME}?bulan=${addMonths(month, -1)}`}
              scroll={false}
              aria-label="Bulan sebelumnya"
              className="flex size-11 items-center justify-center rounded-lg border border-line bg-white"
            >
              <ChevronLeft className="size-4" />
            </Link>
            <span className="min-w-32 text-center text-sm font-semibold text-ink">
              {monthLabel(month)}
            </span>
            {month < today.slice(0, 7) ? (
              <Link
                href={`${PATHNAME}?bulan=${addMonths(month, 1)}`}
                scroll={false}
                aria-label="Bulan berikutnya"
                className="flex size-11 items-center justify-center rounded-lg border border-line bg-white"
              >
                <ChevronRight className="size-4" />
              </Link>
            ) : (
              <span className="size-11" />
            )}
          </div>
        </div>
        {report.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {report.map((row) => (
              <li key={row.personId} className="px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold break-words text-ink">
                      {row.name}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.workDays > 0 ? `Kerja ${row.workDays} hari · ` : ""}
                      diambil {row.takenDays} hari
                    </p>
                  </div>
                  <p className="shrink-0 text-sm font-bold text-ink">
                    {formatRupiah(row.takenTotal)}
                  </p>
                </div>
                {row.missingDates.length > 0 ? (
                  <p className="mt-1 text-xs font-semibold text-[#8a6107]">
                    Belum tercatat: tanggal{" "}
                    {row.missingDates.map((key) => Number(key.slice(8))).join(", ")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            Belum ada uang harian per nama di bulan ini. Catatan lama tetap ada
            di laporan pengeluaran.
          </p>
        )}
      </section>

      {editing ? (
        <WageForm
          key={editing === "new" ? "new" : (editing.personId ?? editing.staffId)}
          person={editing === "new" ? null : editing}
          today={today}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function WageForm({
  person,
  today,
  onClose,
}: {
  person: WagePersonRow | null;
  today: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const latest = person?.current ?? person?.rates[0];
  const [name, setName] = useState(person?.name ?? "");
  const [daily, setDaily] = useState(latest?.daily ?? 0);
  const [monthly, setMonthly] = useState(latest?.monthly ?? 0);
  const [startDate, setStartDate] = useState(today);
  const [isActive, setIsActive] = useState(person?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasAccount = Boolean(person?.staffId);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await apiRequest("/api/admin/wages", {
      method: "POST",
      json: {
        personId: person?.personId ?? undefined,
        staffId: person?.personId ? undefined : (person?.staffId ?? undefined),
        name: hasAccount ? undefined : name,
        dailyAmount: daily,
        monthlyAmount: monthly,
        startDate,
        isActive,
      },
    });
    setSaving(false);
    if (!result.ok) {
      setError(Object.values(result.fields ?? {})[0] ?? result.error);
      return;
    }
    toast.success("Tarif tersimpan.");
    router.refresh();
    onClose();
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={person ? person.name : "Tambah nama tanpa akun"}
      description={
        person ? undefined : "Untuk orang yang dibayar harian tetapi tidak memakai aplikasi."
      }
      size="sm"
    >
      <form onSubmit={save} className="space-y-4">
        {hasAccount ? null : (
          <Field label="Nama" htmlFor="wage-name" required>
            <Input
              id="wage-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={80}
              required
              placeholder="mis. Mang Ujang"
            />
          </Field>
        )}
        <Field
          label="Uang harian"
          htmlFor="wage-daily"
          hint="Diambil dari laci tiap hari kerja. Isi 0 bila tidak ada."
        >
          <MoneyInput id="wage-daily" value={daily} onValueChange={setDaily} />
        </Field>
        <Field
          label="Gaji bulanan"
          htmlFor="wage-monthly"
          hint="Di luar uang harian. Baru disimpan, belum masuk laba rugi."
        >
          <MoneyInput id="wage-monthly" value={monthly} onValueChange={setMonthly} />
        </Field>
        <Field
          label="Berlaku mulai"
          htmlFor="wage-start"
          required
          hint="Hari sebelum tanggal ini tetap memakai tarif lama."
        >
          <Input
            id="wage-start"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            required
          />
        </Field>
        {person ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="size-5 shrink-0 accent-[#c05621]"
            />
            Masuk daftar uang harian
          </label>
        ) : null}
        {person && person.rates.length > 0 ? (
          <div className="rounded-xl bg-canvas p-3 text-sm">
            <p className="font-semibold text-ink">Riwayat tarif</p>
            <ul className="mt-1 space-y-0.5 text-muted-foreground">
              {person.rates.map((rate) => (
                <li key={rate.startDate}>
                  {dayLabel(rate.startDate)}: {formatRupiah(rate.daily)}/hari,{" "}
                  {formatRupiah(rate.monthly)}/bulan
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="field-error">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" loading={saving}>
          Simpan
        </Button>
      </form>
    </Modal>
  );
}
