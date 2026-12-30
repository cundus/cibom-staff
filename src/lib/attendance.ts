/**
 * Aturan absen shift. Modul murni (tanpa akses DB) agar bisa dipakai server,
 * layar staf, dan tes. Semua hasilnya hanya tanda untuk admin; tidak ada yang
 * boleh menahan jualan atau tutup shift.
 */
import { jakartaDateKey } from "@/lib/format";

export type AttendanceKind = "IN" | "OUT";

/** Lebih jauh dari ini diberi tanda (keputusan pemilik 29 Des 2026). */
export const MAX_BRANCH_DISTANCE_M = 100;

/** Absen pulang masih diterima selama ini setelah shift ditutup atau keluar. */
export const ATTENDANCE_OUT_WINDOW_HOURS = 3;

export const LOCATION_ISSUES = ["DENIED", "UNAVAILABLE", "UNSUPPORTED"] as const;
export type LocationIssue = (typeof LOCATION_ISSUES)[number];

export const LOCATION_ISSUE_LABELS: Record<LocationIssue, string> = {
  DENIED: "Izin lokasi ditolak",
  UNAVAILABLE: "GPS tidak terbaca",
  UNSUPPORTED: "HP tidak mendukung lokasi",
};

export const CLOCK_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export type Point = { latitude: number; longitude: number };

/** Jarak dua titik dalam meter (haversine). */
export function distanceMeters(a: Point, b: Point) {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) *
      Math.cos(rad(b.latitude)) *
      Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h))));
}

const DAY_MS = 86_400_000;

/**
 * Menit terlambat masuk atau pulang lebih awal. Jadwal dihitung dari tanggal
 * shift dibuka (WIB), jadi pulang lewat tengah malam tidak dianggap awal.
 * Jam tutup yang lebih kecil dari jam buka berarti tutup keesokan harinya.
 */
export function attendanceOffMinutes(
  kind: AttendanceKind,
  recordedAt: Date,
  shiftOpenedAt: Date,
  hours: { openTime: string; closeTime: string },
) {
  const day = jakartaDateKey(shiftOpenedAt);
  const at = (clock: string) => new Date(`${day}T${clock}:00+07:00`).getTime();
  if (kind === "IN") {
    return Math.max(
      0,
      Math.floor((recordedAt.getTime() - at(hours.openTime)) / 60_000),
    );
  }
  const close =
    at(hours.closeTime) + (hours.closeTime < hours.openTime ? DAY_MS : 0);
  return Math.max(0, Math.ceil((close - recordedAt.getTime()) / 60_000));
}

/** Pilihan batas toleransi terlambat, dalam menit. */
export const LATE_TOLERANCE_OPTIONS = [0, 5, 10, 15, 20, 30, 45, 60] as const;

/** Jam absen masuk paling lambat yang belum ditandai, mis. `09:10`. */
export function lateLimit(openTime: string, toleranceMin: number) {
  const [hour, minute] = openTime.split(":").map(Number);
  const total = (hour * 60 + minute + toleranceMin) % 1440;
  return [Math.floor(total / 60), total % 60]
    .map((part) => String(part).padStart(2, "0"))
    .join(":");
}

/** `09:10` ditulis `09.10` seperti jam lain di aplikasi. */
export const formatClock = (clock: string) => clock.replace(":", ".");

export function formatMinutes(minutes: number) {
  if (minutes < 60) return `${minutes} menit`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} jam${rest ? ` ${rest} menit` : ""}`;
}

export function formatDistance(meters: number) {
  return meters < 1000
    ? `${meters} m`
    : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}

/** Tanda untuk admin dari satu absen; kosong berarti semuanya wajar. */
export function attendanceFlags(record: {
  kind: AttendanceKind;
  photoIssue: string | null;
  locationIssue: LocationIssue | null;
  distanceM: number | null;
  offMinutes: number;
}) {
  const flags: string[] = [];
  if (record.offMinutes > 0) {
    const off = formatMinutes(record.offMinutes);
    flags.push(
      record.kind === "IN" ? `Terlambat ${off}` : `Pulang ${off} lebih awal`,
    );
  }
  if (record.photoIssue) flags.push("Tanpa foto");
  if (record.locationIssue) {
    flags.push(LOCATION_ISSUE_LABELS[record.locationIssue]);
  }
  if (record.distanceM !== null && record.distanceM > MAX_BRANCH_DISTANCE_M) {
    flags.push(`${formatDistance(record.distanceM)} dari cabang`);
  }
  return flags;
}
