import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { cn, formatDate } from "@/lib/format";

/**
 * Perubahan persen terhadap periode sebelumnya. `null` bila periode sebelumnya
 * nol (persen tidak bermakna). Pembagi memakai nilai absolut agar arah tetap
 * benar untuk angka negatif (mis. hasil bersih minus).
 */
export function percentChange(current: number, previous: number) {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

const percentFormat = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

/**
 * Indikator naik/turun dibanding periode sebelumnya, untuk `StatCard`.
 * `invert` untuk metrik yang lebih baik bila turun (mis. pengeluaran).
 */
export function PeriodChange({
  current,
  previous,
  previousRange,
  invert = false,
}: {
  current: number;
  previous: number;
  previousRange: { fromKey: string; toKey: string };
  invert?: boolean;
}) {
  const change = percentChange(current, previous);
  const rangeLabel = formatRange(previousRange.fromKey, previousRange.toKey);
  const title = `Periode sebelumnya (${rangeLabel})`;

  if (change === null) {
    return (
      <span className="text-muted-foreground" title={`${title}: tidak ada data`}>
        — vs periode sebelumnya
      </span>
    );
  }

  const rounded = Math.round(change * 10) / 10;
  const direction = rounded > 0 ? "up" : rounded < 0 ? "down" : "flat";
  const good = direction === "flat" ? null : (direction === "up") !== invert;
  const Icon =
    direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;

  return (
    <span className="inline-flex items-center gap-1" title={title}>
      <span
        className={cn(
          "inline-flex items-center gap-0.5 font-semibold",
          good === null
            ? "text-muted-foreground"
            : good
              ? "text-leaf"
              : "text-berry",
        )}
      >
        <Icon className="size-3" aria-hidden />
        {direction === "up" ? "Naik" : direction === "down" ? "Turun" : "Tetap"}{" "}
        {percentFormat.format(Math.abs(rounded))}%
      </span>
      <span className="text-muted-foreground">vs periode sebelumnya</span>
    </span>
  );
}

function formatRange(fromKey: string, toKey: string) {
  const from = formatDate(`${fromKey}T12:00:00+07:00`);
  if (fromKey === toKey) return from;
  return `${from} – ${formatDate(`${toKey}T12:00:00+07:00`)}`;
}
