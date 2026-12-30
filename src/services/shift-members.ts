import { and, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, type DbExecutor } from "@/db";
import {
  branches,
  branchJoinStaff,
  restockRequests,
  shiftAttendances,
  shiftExpenses,
  shiftMembers,
  shifts,
  transactions,
  users,
} from "@/db/schema";
import { jakartaDateKey } from "@/lib/format";
import { getStaffSchedule } from "@/queries/schedules";
import { shiftStaffNames } from "@/queries/shared";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

const ALREADY_IN_SHIFT =
  "Kamu masih ikut shift lain yang berjalan. Tutup atau keluar dulu dari shift itu.";

/** Indeks database yang menjaga "satu orang satu shift berjalan". */
export function isStaffBusyViolation(error: unknown) {
  return (
    isUniqueViolation(error, "shift_members_one_active_per_staff") ||
    isUniqueViolation(error, "shifts_one_open_per_staff")
  );
}

/** Indeks database yang menjaga "satu cabang satu shift berjalan". */
export function isBranchBusyViolation(error: unknown) {
  return isUniqueViolation(error, "shifts_one_open_per_branch");
}

/** Shift OPEN yang sedang diikuti staff, sebagai pembuka maupun anggota. */
export async function findActiveShiftId(tx: DbExecutor, staffId: string) {
  const [row] = await tx
    .select({ shiftId: shiftMembers.shiftId })
    .from(shiftMembers)
    .where(
      and(eq(shiftMembers.staffId, staffId), eq(shiftMembers.isActive, true)),
    )
    .limit(1);
  return row?.shiftId ?? null;
}

/** Cabang yang shift-nya masih berjalan tidak boleh dibuka lagi. */
export async function assertBranchFree(tx: DbExecutor, branchId: string) {
  const [running] = await tx
    .select({ branchName: branches.name, staffNames: shiftStaffNames })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(and(eq(shifts.branchId, branchId), eq(shifts.status, "OPEN")))
    .limit(1);
  if (running) {
    throw new ServiceError(
      `Shift di ${running.branchName} sedang dijalankan ${running.staffNames}. Gabung ke shift itu, atau minta admin menutupnya bila itu shift lama.`,
      409,
      { branchId: "Cabang ini sudah punya shift berjalan" },
    );
  }
}

/**
 * Pastikan shift bisa dibuka kembali: cabangnya kosong dan semua orangnya
 * (yang belum keluar) tidak sedang menjalankan shift lain.
 */
export async function assertShiftCanReopen(
  tx: DbExecutor,
  shift: { id: string; branchId: string },
) {
  const [branchShift] = await tx
    .select({ staffNames: shiftStaffNames })
    .from(shifts)
    .innerJoin(branches, eq(branches.id, shifts.branchId))
    .where(
      and(
        eq(shifts.branchId, shift.branchId),
        eq(shifts.status, "OPEN"),
        ne(shifts.id, shift.id),
      ),
    )
    .limit(1);
  if (branchShift) {
    throw new ServiceError(
      `Cabang ini sudah punya shift berjalan lain (${branchShift.staffNames}). Tutup shift tersebut dulu.`,
      409,
    );
  }

  const members = await tx
    .select({ staffId: shiftMembers.staffId })
    .from(shiftMembers)
    .where(and(eq(shiftMembers.shiftId, shift.id), isNull(shiftMembers.leftAt)));
  const busy = await tx
    .select({ name: users.name })
    .from(shiftMembers)
    .innerJoin(users, eq(users.id, shiftMembers.staffId))
    .where(
      and(
        inArray(
          shiftMembers.staffId,
          members.map((member) => member.staffId),
        ),
        eq(shiftMembers.isActive, true),
        ne(shiftMembers.shiftId, shift.id),
      ),
    );
  if (busy.length > 0) {
    throw new ServiceError(
      `${busy.map((person) => person.name).join(" & ")} sudah punya shift berjalan lain. Tutup shift tersebut dulu.`,
      409,
    );
  }
}

/** Kunci shift OPEN tanpa melihat siapa pemiliknya. */
async function lockRunningShift(tx: DbExecutor, shiftId: string) {
  const [shift] = await tx
    .select({
      id: shifts.id,
      status: shifts.status,
      branchId: shifts.branchId,
      openerId: shifts.staffId,
      openedAt: shifts.openedAt,
    })
    .from(shifts)
    .where(eq(shifts.id, shiftId))
    .for("update")
    .limit(1);
  if (!shift) throw new ServiceError("Shift tidak ditemukan.", 404);
  if (shift.status !== "OPEN") {
    throw new ServiceError("Shift ini sudah ditutup.", 409);
  }
  return shift;
}

/**
 * Gabung ke shift OPEN yang dibuka orang lain. Hanya staff yang dijadwalkan di
 * cabang itu hari ini atau dipilih admin di menu Cabang. Aman dikirim ulang bila sudah bergabung.
 */
export async function joinShift(shiftId: string, staffId: string) {
  try {
    return await db.transaction(async (tx) => {
      const shift = await lockRunningShift(tx, shiftId);
      const activeShiftId = await findActiveShiftId(tx, staffId);
      if (activeShiftId === shiftId) return { shiftId };
      if (activeShiftId) throw new ServiceError(ALREADY_IN_SHIFT, 409);

      const [allowed] = await tx
        .select({ staffId: branchJoinStaff.staffId })
        .from(branchJoinStaff)
        .where(
          and(
            eq(branchJoinStaff.branchId, shift.branchId),
            eq(branchJoinStaff.staffId, staffId),
          ),
        )
        .limit(1);
      const schedule = await getStaffSchedule(
        staffId,
        jakartaDateKey(shift.openedAt),
        tx,
      );
      const scheduled = schedule?.branchId === shift.branchId;
      if (!allowed && !scheduled) {
        throw new ServiceError(
          "Kamu belum diizinkan bergabung di cabang ini. Minta admin memasukkan namamu di Jadwal cabang.",
          403,
        );
      }

      // Pernah keluar lalu kembali jaga: absen pulangnya diambil lagi nanti.
      const [removedOut] = await tx
        .delete(shiftAttendances)
        .where(
          and(
            eq(shiftAttendances.shiftId, shiftId),
            eq(shiftAttendances.staffId, staffId),
            eq(shiftAttendances.kind, "OUT"),
          ),
        )
        .returning();
      await tx
        .insert(shiftMembers)
        .values({
          shiftId,
          staffId,
          isActive: true,
          isTraining: scheduled && schedule.isTraining,
        })
        .onConflictDoUpdate({
          target: [shiftMembers.shiftId, shiftMembers.staffId],
          set: { isActive: true, leftAt: null },
        });
      await recordAudit(
        {
          actorId: staffId,
          action: AUDIT_ACTIONS.SHIFT_JOIN,
          entityType: AUDIT_ENTITY_TYPES.SHIFT,
          entityId: shiftId,
          reason: "Bergabung ke shift berjalan",
          before: removedOut
            ? {
                absenPulang: {
                  recordedAt: removedOut.recordedAt.toISOString(),
                  photoKey: removedOut.photoKey,
                },
              }
            : {},
          after: { shiftId, branchId: shift.branchId, staffId },
        },
        tx,
      );
      return { shiftId };
    });
  } catch (error) {
    if (isStaffBusyViolation(error)) {
      throw new ServiceError(ALREADY_IN_SHIFT, 409);
    }
    throw error;
  }
}

/**
 * Keluar dari shift sebelum ditutup. Catatan yang sudah dibuat tetap atas
 * namanya; bila belum absen atau mencatat apa pun (salah gabung), namanya dihapus dari
 * shift supaya tidak ikut menanggung selisih kas.
 */
export async function leaveShift(shiftId: string, staffId: string) {
  return db.transaction(async (tx) => {
    const shift = await lockRunningShift(tx, shiftId);
    if (shift.openerId === staffId) {
      throw new ServiceError(
        "Pembuka shift tidak bisa keluar. Tutup shift bila jualan sudah selesai.",
        409,
      );
    }
    if ((await findActiveShiftId(tx, staffId)) !== shiftId) {
      throw new ServiceError("Kamu tidak sedang ikut shift ini.", 409);
    }

    const [activity] = await tx
      .select({
        exists: sql<boolean>`${or(
          sql`exists (select 1 from ${transactions} where ${transactions.shiftId} = ${shiftId} and ${transactions.staffId} = ${staffId})`,
          sql`exists (select 1 from ${shiftExpenses} where ${shiftExpenses.shiftId} = ${shiftId} and ${shiftExpenses.createdById} = ${staffId})`,
          sql`exists (select 1 from ${restockRequests} where ${restockRequests.shiftId} = ${shiftId} and ${restockRequests.requestedById} = ${staffId})`,
          sql`exists (select 1 from ${shiftAttendances} where ${shiftAttendances.shiftId} = ${shiftId} and ${shiftAttendances.staffId} = ${staffId})`,
        )}`,
      })
      .from(sql`(select 1) one`);
    const membership = and(
      eq(shiftMembers.shiftId, shiftId),
      eq(shiftMembers.staffId, staffId),
    );
    if (activity.exists) {
      await tx
        .update(shiftMembers)
        .set({ isActive: false, leftAt: new Date() })
        .where(membership);
    } else {
      await tx.delete(shiftMembers).where(membership);
    }

    await recordAudit(
      {
        actorId: staffId,
        action: AUDIT_ACTIONS.SHIFT_LEAVE,
        entityType: AUDIT_ENTITY_TYPES.SHIFT,
        entityId: shiftId,
        reason: "Keluar dari shift berjalan",
        before: { shiftId, branchId: shift.branchId, staffId },
        after: { hasRecords: activity.exists },
      },
      tx,
    );
    return { shiftId };
  });
}
