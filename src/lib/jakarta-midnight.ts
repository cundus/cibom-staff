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
