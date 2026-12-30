import { formatDate, jakartaDateKey } from "./format";

/** Cara memilih periode di menu Keuangan. */
export type PeriodMode = "day" | "month" | "range";

export function addDays(dateKey: string, days: number) {
  const date = new Date(`${dateKey}T12:00:00+07:00`);
  date.setUTCDate(date.getUTCDate() + days);
  return jakartaDateKey(date);
}

/** Geser bulan `YYYY-MM` sebanyak `delta` bulan. */
export function addMonths(monthKey: string, delta: number) {
  const [year, month] = monthKey.split("-").map(Number);
  const index = year * 12 + (month - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/** Tanggal pertama dan terakhir dari bulan `YYYY-MM`. */
export function monthRange(monthKey: string) {
  return {
    from: `${monthKey}-01`,
    to: addDays(`${addMonths(monthKey, 1)}-01`, -1),
  };
}

/** Kenali cara pilih dari tanggalnya, supaya tautan lama tetap terbaca benar. */
export function periodMode(fromKey: string, toKey: string): PeriodMode {
  if (fromKey === toKey) return "day";
  const month = monthRange(fromKey.slice(0, 7));
  return month.from === fromKey && month.to === toKey ? "month" : "range";
}

const noon = (dateKey: string) => `${dateKey}T12:00:00+07:00`;

export function monthLabel(monthKey: string) {
  // Bukan formatDate: fungsi itu selalu menambahkan angka tanggal.
  return new Intl.DateTimeFormat("id-ID", {
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(new Date(noon(`${monthKey}-01`)));
}

export function periodLabel(fromKey: string, toKey: string) {
  const mode = periodMode(fromKey, toKey);
  if (mode === "month") return monthLabel(fromKey.slice(0, 7));
  const long = { day: "numeric", month: "long", year: "numeric" } as const;
  if (mode === "day") {
    return formatDate(noon(fromKey), { weekday: "long", ...long });
  }
  return `${formatDate(noon(fromKey), long)} – ${formatDate(noon(toKey), long)}`;
}
