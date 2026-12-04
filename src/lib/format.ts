export { cn } from "@/lib/utils";

export const JAKARTA_TZ = "Asia/Jakarta";

export function formatRupiah(value: number | null | undefined) {
  const amount = Number(value ?? 0);
  const sign = amount < 0 ? "-" : "";
  return `${sign}Rp ${new Intl.NumberFormat("id-ID").format(Math.abs(amount))}`;
}

export function formatNumber(value: number | null | undefined) {
  return new Intl.NumberFormat("id-ID").format(Number(value ?? 0));
}

export function formatDate(date: Date | string, options?: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    ...options,
  }).format(new Date(date));
}

export function formatDateTime(
  date: Date | string,
  options?: Intl.DateTimeFormatOptions,
) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...options,
  }).format(new Date(date));
}

export function formatTime(date: Date | string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(date));
}

export function formatLongDate(date: Date | string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(date));
}

export function formatDayLabel(date: Date | string) {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: JAKARTA_TZ,
    weekday: "short",
  }).format(new Date(date));
}

/** yyyy-MM-dd for a date in Asia/Jakarta. */
export function jakartaDateKey(date: Date | string = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: JAKARTA_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(date));
}

/** Date range boundaries for a yyyy-MM-dd in Asia/Jakarta (UTC+7). */
export function jakartaRange(fromKey: string, toKey: string) {
  const from = new Date(`${fromKey}T00:00:00+07:00`);
  const to = new Date(`${toKey}T23:59:59.999+07:00`);
  return { from, to };
}

/** Selisih hari kalender WIB (`to - from`), positif bila `to` lebih lambat. */
export function jakartaDayDifference(
  from: Date | string,
  to: Date | string = new Date(),
) {
  const fromKey = jakartaDateKey(from);
  const toKey = jakartaDateKey(to);
  return Math.round(
    (new Date(`${toKey}T00:00:00+07:00`).getTime() -
      new Date(`${fromKey}T00:00:00+07:00`).getTime()) /
      86_400_000,
  );
}

/**
 * Label selisih hari untuk setoran H+1/H+2. Contoh: `Hari yang sama`, `H+1`,
 * `H+2`. Nilai negatif (uang diterima sebelum tanggal acuan) dianggap sama.
 */
export function dayOffsetLabel(
  from: Date | string,
  to: Date | string = new Date(),
) {
  const difference = jakartaDayDifference(from, to);
  if (difference <= 0) return "Hari yang sama";
  return `H+${difference}`;
}

export function shiftDuration(openedAt: Date | string, closedAt?: Date | string | null) {
  const end = closedAt ? new Date(closedAt).getTime() : Date.now();
  const start = new Date(openedAt).getTime();
  const minutes = Math.max(0, Math.floor((end - start) / 60_000));
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} menit`;
  return `${hours} jam${rest ? ` ${rest} mnt` : ""}`;
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

export function greeting(date = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: JAKARTA_TZ,
      hour: "2-digit",
      hour12: false,
    }).format(date),
  );
  if (hour < 11) return "Selamat pagi";
  if (hour < 15) return "Selamat siang";
  if (hour < 19) return "Selamat sore";
  return "Selamat malam";
}

export function relativeDayLabel(dateKey: string) {
  const today = jakartaDateKey();
  const yesterday = jakartaDateKey(new Date(Date.now() - 86_400_000));
  if (dateKey === today) return "Hari ini";
  if (dateKey === yesterday) return "Kemarin";
  return formatDate(`${dateKey}T12:00:00+07:00`);
}

export const CATEGORY_META: Record<string, { emoji: string; tone: string }> = {
  Gorengan: { emoji: "🍢", tone: "bg-amber-100 text-amber-800" },
  Snack: { emoji: "🍿", tone: "bg-orange-100 text-orange-800" },
  Minuman: { emoji: "🥤", tone: "bg-sky-100 text-sky-800" },
  Lainnya: { emoji: "🛍️", tone: "bg-stone-100 text-stone-700" },
};

export function categoryMeta(category: string) {
  return CATEGORY_META[category] ?? CATEGORY_META.Lainnya;
}

export const PRODUCT_CATEGORIES = ["Gorengan", "Snack", "Minuman", "Lainnya"] as const;
