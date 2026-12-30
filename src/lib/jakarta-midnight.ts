import { jakartaDateKey } from "@/lib/format";

/** Tengah malam WIB yang mengawali hari dari `date`. */
export function jakartaMidnight(date: Date) {
  return new Date(`${jakartaDateKey(date)}T00:00:00+07:00`);
}

const DAY_MS = 86_400_000;

/** Tengah malam WIB pertama setelah `date`. */
export function nextJakartaMidnight(date: Date) {
  return new Date(jakartaMidnight(date).getTime() + DAY_MS);
}

/**
 * Shift yang lupa ditutup baru ditutup sistem jam 02.00 WIB, karena sebagian
 * cabang masih jualan lewat tengah malam (keputusan pemilik 30 Des 2026).
 */
const AUTO_CLOSE_DELAY_MS = 2 * 3_600_000;

/** Jam 02.00 terakhir yang sudah lewat pada `now`. */
export function lastAutoClose(now: Date) {
  return new Date(autoCloseBefore(now).getTime() + AUTO_CLOSE_DELAY_MS);
}

/** Shift yang dibuka sebelum waktu ini sudah harus ditutup pada `now`. */
export function autoCloseBefore(now: Date) {
  return jakartaMidnight(new Date(now.getTime() - AUTO_CLOSE_DELAY_MS));
}

/** Jam 02.00 setelah hari shift dibuka. */
export function autoCloseTime(openedAt: Date) {
  return new Date(nextJakartaMidnight(openedAt).getTime() + AUTO_CLOSE_DELAY_MS);
}
