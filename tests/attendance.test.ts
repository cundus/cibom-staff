import assert from "node:assert/strict";
import test from "node:test";
import {
  attendanceFlags,
  attendanceOffMinutes,
  distanceMeters,
  formatDistance,
  formatMinutes,
  lateLimit,
} from "../src/lib/attendance";

const hours = { openTime: "10:00", closeTime: "21:00" };
const wib = (value: string) => new Date(`${value}:00+07:00`);
const opened = wib("2026-12-29T09:30");

test("jarak dua titik dalam meter", () => {
  const a = { latitude: -6.9, longitude: 107.6 };
  assert.equal(distanceMeters(a, a), 0);
  // 0,001 derajat lintang sekitar 111 meter.
  assert.equal(distanceMeters(a, { latitude: -6.901, longitude: 107.6 }), 111);
  assert.equal(formatDistance(111), "111 m");
  assert.equal(formatDistance(2_340), "2,3 km");
});

test("terlambat masuk dihitung dari jam buka cabang", () => {
  const late = (at: string) => attendanceOffMinutes("IN", wib(at), opened, hours);
  assert.equal(late("2026-12-29T09:40"), 0);
  assert.equal(late("2026-12-29T10:00"), 0);
  assert.equal(late("2026-12-29T10:25"), 25);
});

test("pulang awal, termasuk pulang dan tutup lewat tengah malam", () => {
  const early = (at: string, h = hours) =>
    attendanceOffMinutes("OUT", wib(at), opened, h);
  assert.equal(early("2026-12-29T20:15"), 45);
  assert.equal(early("2026-12-29T21:00"), 0);
  assert.equal(early("2026-12-30T00:10"), 0);
  const night = { openTime: "16:00", closeTime: "01:00" };
  assert.equal(early("2026-12-29T23:30", night), 90);
  assert.equal(early("2026-12-30T01:05", night), 0);
  assert.equal(formatMinutes(90), "1 jam 30 menit");
});

test("tanda hanya muncul bila ada yang perlu dicek", () => {
  const ok = {
    kind: "IN" as const,
    photoIssue: null,
    locationIssue: null,
    distanceM: 100,
    offMinutes: 0,
  };
  assert.deepEqual(attendanceFlags(ok), []);
  assert.deepEqual(attendanceFlags({ ...ok, distanceM: null }), []);
  assert.deepEqual(
    attendanceFlags({
      ...ok,
      photoIssue: "Kamera rusak",
      distanceM: 101,
      offMinutes: 5,
    }),
    ["Terlambat 5 menit", "Tanpa foto", "101 m dari cabang"],
  );
  assert.deepEqual(
    attendanceFlags({ ...ok, kind: "OUT", distanceM: null, locationIssue: "DENIED", offMinutes: 61 }),
    ["Pulang 1 jam 1 menit lebih awal", "Izin lokasi ditolak"],
  );
});

test("batas toleransi ditulis sebagai jam", () => {
  assert.equal(lateLimit("09:00", 0), "09:00");
  assert.equal(lateLimit("09:30", 45), "10:15");
  assert.equal(lateLimit("23:50", 15), "00:05");
});
