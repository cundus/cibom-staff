import { jakartaDateKey } from "@/lib/format";

/** Alasan pindah cabang mendadak yang bisa dipilih staff. */
export const MOVE_REASONS = [
  "Dipindah admin",
  "Menggantikan teman",
  "Jadwalnya salah",
  "Lainnya",
] as const;

/** Setelah jam 20.00 barang yang dicatat adalah untuk jualan besok. */
const EVENING_MS = 4 * 3_600_000;

/** Hari jualan yang sedang disiapkan. */
export function scheduleDateKey(now = new Date()) {
  return jakartaDateKey(new Date(now.getTime() + EVENING_MS));
}
