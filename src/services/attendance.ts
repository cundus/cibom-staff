import { and, eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import {
  branches,
  shiftAttendances,
  shiftMembers,
  shifts,
} from "@/db/schema";
import {
  ATTENDANCE_OUT_WINDOW_HOURS,
  attendanceOffMinutes,
  distanceMeters,
} from "@/lib/attendance";
import { deleteProofObject, uploadProofImage } from "@/lib/storage";
import type { attendanceSchema } from "@/lib/validation";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { ServiceError } from "./errors";

type AttendanceInput = z.infer<typeof attendanceSchema>;
type Photo = { buffer: Uint8Array; mimeType: string };

/** Penyimpanan foto yang sedang mati tidak boleh menggagalkan absen. */
async function storePhoto(photo: Photo) {
  try {
    const { key } = await uploadProofImage({ ...photo, folder: "attendance" });
    return { photoKey: key, photoIssue: null };
  } catch (error) {
    if (error instanceof ServiceError && error.status < 500) throw error;
    console.error("[CIBOM absen] foto gagal disimpan", error);
    return { photoKey: null, photoIssue: "Foto gagal disimpan oleh sistem" };
  }
}

/**
 * Catat absen masuk (selama ikut shift berjalan) atau pulang (setelah shift
 * ditutup atau keluar). Absen pertama yang berlaku; kirim ulang aman. Jarak,
 * jam, foto, dan lokasi yang bermasalah hanya disimpan sebagai tanda.
 */
export async function recordAttendance(
  shiftId: string,
  staffId: string,
  input: AttendanceInput,
  photo: Photo | null,
) {
  const recordedAt = new Date();
  const [row] = await db
    .select({
      status: shifts.status,
      openedAt: shifts.openedAt,
      closedAt: shifts.closedAt,
      reopenCount: shifts.reopenCount,
      isActive: shiftMembers.isActive,
      leftAt: shiftMembers.leftAt,
      latitude: branches.latitude,
      longitude: branches.longitude,
      openTime: branches.openTime,
      closeTime: branches.closeTime,
      lateToleranceMin: branches.lateToleranceMin,
    })
    .from(shiftMembers)
    .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(
      and(eq(shiftMembers.shiftId, shiftId), eq(shiftMembers.staffId, staffId)),
    )
    .limit(1);
  if (!row) throw new ServiceError("Kamu tidak ikut shift ini.", 403);

  const same = and(
    eq(shiftAttendances.shiftId, shiftId),
    eq(shiftAttendances.staffId, staffId),
    eq(shiftAttendances.kind, input.kind),
  );
  const findExisting = async () => {
    const [found] = await db
      .select({
        id: shiftAttendances.id,
        recordedAt: shiftAttendances.recordedAt,
      })
      .from(shiftAttendances)
      .where(same)
      .limit(1);
    return found;
  };
  const existing = await findExisting();
  if (existing) return { ...existing, isNew: false };

  if (row.status === "CANCELLED" || row.reopenCount > 0) {
    throw new ServiceError("Shift ini tidak menerima absen lagi.", 409);
  }
  if (input.kind === "IN") {
    if (!row.isActive) {
      throw new ServiceError("Shift ini sudah selesai, absen masuk ditutup.", 409);
    }
  } else {
    const endedAt = row.leftAt ?? row.closedAt;
    if (!endedAt) {
      throw new ServiceError("Absen pulang diisi setelah shift ditutup.", 409);
    }
    if (
      recordedAt.getTime() - endedAt.getTime() >
      ATTENDANCE_OUT_WINDOW_HOURS * 3_600_000
    ) {
      throw new ServiceError("Waktu absen pulang sudah lewat. Hubungi admin.", 409);
    }
  }
  if (!photo && !input.photoIssue) {
    throw new ServiceError("Ambil foto dulu, atau tulis alasannya.", 400, {
      photoIssue: "Tulis alasan kenapa tidak bisa foto",
    });
  }

  const stored = photo
    ? await storePhoto(photo)
    : { photoKey: null, photoIssue: input.photoIssue! };
  const point =
    input.latitude !== undefined && input.longitude !== undefined
      ? { latitude: input.latitude, longitude: input.longitude }
      : null;
  const hours =
    row.openTime && row.closeTime
      ? { openTime: row.openTime, closeTime: row.closeTime }
      : null;

  const offMinutes = hours
    ? attendanceOffMinutes(input.kind, recordedAt, row.openedAt, hours)
    : 0;
  const tolerated =
    input.kind === "IN" && offMinutes <= row.lateToleranceMin;

  const [created] = await db
    .insert(shiftAttendances)
    .values({
      shiftId,
      staffId,
      kind: input.kind,
      recordedAt,
      ...stored,
      latitude: point?.latitude ?? null,
      longitude: point?.longitude ?? null,
      accuracyM:
        point && input.accuracy !== undefined ? Math.round(input.accuracy) : null,
      locationIssue: point ? null : (input.locationIssue ?? "UNAVAILABLE"),
      distanceM:
        point && row.latitude !== null && row.longitude !== null
          ? distanceMeters(point, {
              latitude: row.latitude,
              longitude: row.longitude,
            })
          : null,
      scheduledTime: hours
        ? input.kind === "IN"
          ? hours.openTime
          : hours.closeTime
        : null,
      offMinutes: tolerated ? 0 : offMinutes,
    })
    .onConflictDoNothing()
    .returning({
      id: shiftAttendances.id,
      recordedAt: shiftAttendances.recordedAt,
    });
  if (created) return { ...created, isNew: true };

  // Terkirim dua kali bersamaan: yang pertama berlaku, foto kedua dibuang.
  if (stored.photoKey) {
    await deleteProofObject(stored.photoKey).catch((error) =>
      console.error("[CIBOM absen] foto ganda gagal dihapus", error),
    );
  }
  const winner = await findExisting();
  if (!winner) throw new ServiceError("Absen belum tersimpan. Coba lagi.", 409);
  return { ...winner, isNew: false };
}

/** Jadikan lokasi sebuah absen sebagai titik cabangnya. */
export async function setBranchPoint(attendanceId: string, actorId: string) {
  return db.transaction(async (tx) => {
    const [source] = await tx
      .select({
        branchId: shifts.branchId,
        latitude: shiftAttendances.latitude,
        longitude: shiftAttendances.longitude,
        accuracyM: shiftAttendances.accuracyM,
      })
      .from(shiftAttendances)
      .innerJoin(shifts, eq(shifts.id, shiftAttendances.shiftId))
      .where(eq(shiftAttendances.id, attendanceId))
      .limit(1);
    if (!source) throw new ServiceError("Absen tidak ditemukan.", 404);
    if (source.latitude === null || source.longitude === null) {
      throw new ServiceError("Absen ini tidak punya lokasi.", 409);
    }
    const [before] = await tx
      .select({
        name: branches.name,
        latitude: branches.latitude,
        longitude: branches.longitude,
      })
      .from(branches)
      .where(eq(branches.id, source.branchId))
      .for("update")
      .limit(1);
    const point = { latitude: source.latitude, longitude: source.longitude };
    await tx
      .update(branches)
      .set({ ...point, updatedAt: new Date() })
      .where(eq(branches.id, source.branchId));
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.BRANCH_POINT_SET,
        entityType: AUDIT_ENTITY_TYPES.BRANCH,
        entityId: source.branchId,
        reason: "Titik cabang diambil dari absen staff",
        before,
        after: {
          name: before.name,
          ...point,
          accuracyM: source.accuracyM,
          attendanceId,
        },
      },
      tx,
    );
    return { branchName: before.name };
  });
}
