"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import {
  addDays,
  addMonths,
  monthLabel,
  monthRange,
  periodLabel,
  periodMode,
  type PeriodMode,
} from "@/lib/period";
import { cn } from "@/lib/utils";

const MODES: { value: PeriodMode; label: string }[] = [
  { value: "day", label: "Per hari" },
  { value: "month", label: "Per bulan" },
  { value: "range", label: "Rentang tanggal" },
];

const MONTHS_BACK = 24;

const stepClass =
  "flex size-11 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink transition hover:border-[#d8c5b4] disabled:cursor-not-allowed disabled:opacity-40";

/** Pilih periode keuangan per hari, per bulan, atau rentang tanggal bebas. */
export function FinancePeriodPicker({
  pathname,
  query,
  fromKey,
  toKey,
  today,
}: {
  pathname: string;
  /** Filter lain (unit, cabang, status) yang tetap dipertahankan. */
  query: string;
  fromKey: string;
  toKey: string;
  today: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<PeriodMode>(periodMode(fromKey, toKey));
  const [draft, setDraft] = useState({ from: fromKey, to: toKey });
  const [applied, setApplied] = useState({ from: fromKey, to: toKey });

  // Periode berubah dari luar (tombol kembali, menu lain): ikuti yang tampil.
  if (applied.from !== fromKey || applied.to !== toKey) {
    setApplied({ from: fromKey, to: toKey });
    setDraft({ from: fromKey, to: toKey });
    // Rentang yang kebetulan satu hari atau satu bulan tetap di pilihan rentang.
    if (mode !== "range") setMode(periodMode(fromKey, toKey));
  }

  function go(from: string, to: string) {
    const params = new URLSearchParams(query);
    params.set("from", from);
    params.set("to", to);
    startTransition(() => {
      router.push(`${pathname}?${params}`, { scroll: false });
    });
  }

  function goMonth(monthKey: string) {
    const range = monthRange(monthKey);
    go(range.from, range.to);
  }

  function changeMode(next: PeriodMode) {
    if (next === mode) return;
    setMode(next);
    const anchor = toKey > today ? today : toKey;
    if (next === "day") go(anchor, anchor);
    if (next === "month") goMonth(anchor.slice(0, 7));
  }

  const month = fromKey.slice(0, 7);
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: MONTHS_BACK }, (_, index) =>
    addMonths(thisMonth, -index),
  );
  if (!months.includes(month)) months.push(month);

  return (
    <div aria-busy={pending} className={cn("space-y-3", pending && "opacity-60")}>
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Cara pilih periode"
          className="grid grid-cols-3 gap-1 rounded-xl bg-canvas p-1"
        >
          {MODES.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={mode === item.value}
              onClick={() => changeMode(item.value)}
              className={cn(
                "min-h-10 rounded-lg px-2.5 text-xs font-semibold transition sm:px-4",
                mode === item.value
                  ? "bg-espresso text-white"
                  : "text-muted-foreground hover:text-ink",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p aria-live="polite" className="text-sm font-semibold text-ink">
          {periodLabel(fromKey, toKey)}
        </p>
      </div>

      {mode === "day" ? (
        <div className="flex max-w-md items-center gap-2">
          <button
            type="button"
            aria-label="Hari sebelumnya"
            className={stepClass}
            onClick={() => go(addDays(fromKey, -1), addDays(fromKey, -1))}
          >
            <ChevronLeft className="size-4" />
          </button>
          <input
            type="date"
            aria-label="Pilih tanggal"
            value={draft.from}
            max={today}
            onChange={(event) => {
              const value = event.target.value;
              setDraft({ from: value, to: value });
              // Tahun yang sedang diketik (mis. 0002) belum dianggap pilihan.
              if (value >= "2000-01-01" && value <= today) go(value, value);
            }}
            className="input-base min-w-0 flex-1 rounded-lg"
          />
          <button
            type="button"
            aria-label="Hari berikutnya"
            className={stepClass}
            disabled={fromKey >= today}
            onClick={() => go(addDays(fromKey, 1), addDays(fromKey, 1))}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      ) : null}

      {mode === "month" ? (
        <div className="flex max-w-md items-center gap-2">
          <button
            type="button"
            aria-label="Bulan sebelumnya"
            className={stepClass}
            onClick={() => goMonth(addMonths(month, -1))}
          >
            <ChevronLeft className="size-4" />
          </button>
          <select
            aria-label="Pilih bulan"
            value={month}
            onChange={(event) => goMonth(event.target.value)}
            className="input-base min-w-0 flex-1 rounded-lg pr-8"
          >
            {months.map((key) => (
              <option key={key} value={key}>
                {monthLabel(key)}
              </option>
            ))}
          </select>
          <button
            type="button"
            aria-label="Bulan berikutnya"
            className={stepClass}
            disabled={month >= thisMonth}
            onClick={() => goMonth(addMonths(month, 1))}
          >
            <ChevronRight className="size-4" />
          </button>
        </div>
      ) : null}

      {mode === "range" ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            go(draft.from, draft.to);
          }}
          className="grid max-w-2xl grid-cols-2 items-end gap-2.5 sm:grid-cols-[1fr_1fr_auto]"
        >
          <label className="min-w-0 text-xs font-semibold text-muted-foreground">
            Dari tanggal
            <input
              type="date"
              required
              value={draft.from}
              onChange={(event) =>
                setDraft({ ...draft, from: event.target.value })
              }
              className="input-base mt-1 rounded-lg"
            />
          </label>
          <label className="min-w-0 text-xs font-semibold text-muted-foreground">
            Sampai tanggal
            <input
              type="date"
              required
              value={draft.to}
              onChange={(event) =>
                setDraft({ ...draft, to: event.target.value })
              }
              className="input-base mt-1 rounded-lg"
            />
          </label>
          <button
            type="submit"
            className={buttonClass({
              size: "md",
              className: "col-span-2 px-5 sm:col-span-1",
            })}
          >
            Tampilkan
          </button>
        </form>
      ) : null}
    </div>
  );
}
