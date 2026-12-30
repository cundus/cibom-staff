import { and, eq, isNull, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { branches, branchSchedules, users } from "@/db/schema";
import { formatDate } from "@/lib/format";
import type { scheduleCreateSchema, scheduleLinkSchema } from "@/lib/validation";
import { getStaffSchedule } from "@/queries/schedules";
import type { AdminNotification } from "./admin-notifications";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { ServiceError } from "./errors";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CreateInput = z.infer<typeof scheduleCreateSchema>;
type LinkInput = z.infer<typeof scheduleLinkSchema>;

/** Antrekan perubahan jadwal satu orang. */
async function lockPerson(tx: Transaction, key: string) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`schedule:${key.toLowerCase()}`}))`,
  );
}

async function requireStaff(tx: Transaction, staffId: string) {
  const [staff] = await tx
    .select({ name: users.name, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, staffId))
    .limit(1);
  if (!staff?.isActive || staff.role !== "STAFF_PENJUALAN") {
    throw new ServiceError("Pilih staff penjualan yang aktif.", 400, {
      staffId: "Pilih staff lain",
    });
  }
  return staff.name;
}

const ofPerson = (person: { staffId?: string; personName?: string }) =>
  person.staffId
    ? eq(branchSchedules.staffId, person.staffId)
    : sql`lower(${branchSchedules.personName}) = ${person.personName!.toLowerCase()}`;

/** Atur cabang tetap, perubahan sementara, atau libur untuk satu orang. */
export async function createSchedule(input: CreateInput, actorId: string) {
  return db.transaction(async (tx) => {
    await lockPerson(tx, input.staffId ?? input.personName!);
    let person = input.personName ?? "";
    if (input.staffId) {
      person = await requireStaff(tx, input.staffId);
    } else {
      const [account] = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            sql`lower(${users.name}) = ${person.toLowerCase()}`,
            eq(users.role, "STAFF_PENJUALAN"),
            eq(users.isActive, true),
          ),
        )
        .limit(1);
      if (account) {
        throw new ServiceError(
          `${person} sudah punya akun. Pilih namanya di kolom akun.`,
          409,
          { personName: "Pilih dari akun" },
        );
      }
    }
    let branchName: string | null = null;
    if (input.branchId) {
      const [branch] = await tx
        .select({ name: branches.name })
        .from(branches)
        .where(and(eq(branches.id, input.branchId), eq(branches.isActive, true)))
        .limit(1);
      if (!branch) {
        throw new ServiceError("Cabang tidak ditemukan atau nonaktif.", 400, {
          branchId: "Pilih cabang lain",
        });
      }
      branchName = branch.name;
    }

    // Cabang tetap yang mulai di tanggal sama diganti, bukan ditumpuk.
    if (!input.endDate) {
      await tx
        .delete(branchSchedules)
        .where(
          and(
            ofPerson(input),
            isNull(branchSchedules.endDate),
            eq(branchSchedules.startDate, input.startDate),
          ),
        );
    }
    const [created] = await tx
      .insert(branchSchedules)
      .values({
        branchId: input.branchId,
        staffId: input.staffId ?? null,
        personName: input.staffId ? null : input.personName!,
        isTraining: input.branchId !== null && input.isTraining,
        startDate: input.startDate,
        endDate: input.endDate,
        note: input.note ?? null,
        createdById: actorId,
      })
      .returning();
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.SCHEDULE_SET,
        entityType: AUDIT_ENTITY_TYPES.BRANCH_SCHEDULE,
        entityId: created.id,
        reason: input.note ?? "Atur jadwal cabang",
        before: {},
        after: {
          name: person,
          cabang: branchName ?? "Libur",
          startDate: created.startDate,
          endDate: created.endDate,
          isTraining: created.isTraining,
        },
      },
      tx,
    );
    return { id: created.id };
  });
}

/** Hapus satu catatan; jadwal lain milik orang itu berlaku lagi. */
export async function deleteSchedule(id: string, actorId: string) {
  return db.transaction(async (tx) => {
    const [removed] = await tx
      .delete(branchSchedules)
      .where(eq(branchSchedules.id, id))
      .returning();
    if (!removed) {
      throw new ServiceError("Jadwal ini sudah dihapus. Muat ulang halaman.", 404);
    }
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.SCHEDULE_DELETE,
        entityType: AUDIT_ENTITY_TYPES.BRANCH_SCHEDULE,
        entityId: id,
        reason: "Hapus jadwal cabang",
        before: {
          branchId: removed.branchId,
          staffId: removed.staffId,
          personName: removed.personName,
          startDate: removed.startDate,
          endDate: removed.endDate,
        },
        after: {},
      },
      tx,
    );
  });
}

/** Karyawan yang tadinya diketik kini punya akun: pindahkan semua jadwalnya. */
export async function linkSchedulePerson(input: LinkInput, actorId: string) {
  return db.transaction(async (tx) => {
    await lockPerson(tx, input.personName);
    await lockPerson(tx, input.staffId);
    const name = await requireStaff(tx, input.staffId);
    const rows = await tx
      .update(branchSchedules)
      .set({ staffId: input.staffId, personName: null })
      .where(ofPerson({ personName: input.personName }))
      .returning({ id: branchSchedules.id });
    if (rows.length === 0) {
      throw new ServiceError("Nama ini tidak ada lagi di jadwal.", 404);
    }
    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.SCHEDULE_LINK,
        entityType: AUDIT_ENTITY_TYPES.STAFF,
        entityId: input.staffId,
        reason: "Tautkan nama di jadwal ke akun",
        before: { personName: input.personName },
        after: { name, jumlahJadwal: rows.length },
      },
      tx,
    );
  });
}

export type ScheduleMove = {
  staffName: string;
  fromBranch: string;
  toBranch: string;
  reason: string | null;
  dateKey: string;
};

/**
 * Barang dicatat untuk cabang yang beda dari jadwal: jadwal hari itu mengikuti
 * kenyataan. Hanya mengembalikan perpindahan bila orangnya memang sudah
 * dijadwalkan di tempat lain, untuk dikabarkan ke admin.
 */
export async function followActualBranchTx(
  tx: Transaction,
  input: {
    staffId: string;
    branchId: string;
    dateKey: string;
    reason?: string;
  },
  actorId: string,
): Promise<ScheduleMove | null> {
  await lockPerson(tx, input.staffId);
  const current = await getStaffSchedule(input.staffId, input.dateKey, tx);
  if (current?.branchId === input.branchId) return null;

  const [names] = await tx
    .select({ staffName: users.name, toBranch: branches.name })
    .from(users)
    .innerJoin(branches, eq(branches.id, input.branchId))
    .where(eq(users.id, input.staffId))
    .limit(1);
  const [created] = await tx
    .insert(branchSchedules)
    .values({
      branchId: input.branchId,
      staffId: input.staffId,
      isTraining: current?.isTraining ?? false,
      startDate: input.dateKey,
      endDate: input.dateKey,
      note: input.reason ?? null,
      isSudden: true,
      createdById: actorId,
    })
    .returning({ id: branchSchedules.id });
  if (!current) return null;

  const fromBranch = current.branchName ?? "Libur";
  await recordAudit(
    {
      actorId,
      action: AUDIT_ACTIONS.SCHEDULE_MOVE,
      entityType: AUDIT_ENTITY_TYPES.BRANCH_SCHEDULE,
      entityId: created.id,
      reason: input.reason ?? "Barang dicatat untuk cabang lain",
      before: { name: names.staffName, cabang: fromBranch },
      after: { name: names.staffName, cabang: names.toBranch, tanggal: input.dateKey },
    },
    tx,
  );
  return {
    ...names,
    fromBranch,
    reason: input.reason ?? null,
    dateKey: input.dateKey,
  };
}

export function scheduleMoveNotification(
  move: ScheduleMove | null,
): AdminNotification | null {
  if (!move) return null;
  const day = formatDate(`${move.dateKey}T12:00:00+07:00`, { year: undefined });
  return {
    title: `Pindah cabang: ${move.staffName}`,
    body: `${day}: jadwalnya ${move.fromBranch}, sekarang ${move.toBranch}.${
      move.reason ? ` Alasan: ${move.reason}.` : ""
    }`,
    url: `/admin/jadwal?tanggal=${move.dateKey}`,
    tag: `schedule-${move.dateKey}-${move.staffName}`,
    permissions: ["schedule:manage"],
  };
}
