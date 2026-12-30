import { eq, inArray, or, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import { branches, branchJoinStaff, businessUnits, users } from "@/db/schema";
import type {
  branchHoursSchema,
  branchSchema,
  branchUpdateSchema,
} from "@/lib/validation";
import { isBranchNameTaken } from "@/queries/branches";
import { hasOpenShift } from "@/queries/shifts";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type BranchInput = z.infer<typeof branchSchema>;
type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;

const NAME_TAKEN = "Nama cabang sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/**
 * Ambil unit usaha tujuan. Tanpa `businessUnitId` dipakai CIMOL agar klien
 * lama (mis. tes integrasi) tetap bisa membuat cabang.
 */
async function resolveBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | undefined,
  requireActive: boolean,
) {
  const [unit] = await executor
    .select({
      id: businessUnits.id,
      name: businessUnits.name,
      isActive: businessUnits.isActive,
    })
    .from(businessUnits)
    .where(
      businessUnitId
        ? eq(businessUnits.id, businessUnitId)
        : eq(sql`lower(${businessUnits.code})`, "cimol"),
    )
    .limit(1);

  if (!unit) {
    throw new ServiceError(
      businessUnitId
        ? "Unit usaha tidak ditemukan."
        : "Unit usaha CIMOL belum tersedia. Buat unit usaha terlebih dahulu.",
      400,
      { businessUnitId: "Pilih unit usaha yang valid" },
    );
  }
  if (requireActive && !unit.isActive) {
    throw new ServiceError("Unit usaha tidak aktif.", 400, {
      businessUnitId: "Pilih unit usaha yang aktif",
    });
  }
  return unit;
}

/** Tambah cabang baru (boleh oleh staff saat buka shift maupun admin). */
export async function createBranch(input: BranchInput, createdById: string) {
  return db.transaction(async (tx) => {
    const unit = await resolveBusinessUnit(
      tx,
      input.businessUnitId,
      true,
    );

    const [branch] = await onUniqueViolation(
      () =>
        tx
          .insert(branches)
          .values({
            name: input.name,
            address: input.address || null,
            businessUnitId: unit.id,
            createdById,
          })
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
            businessUnitId: branches.businessUnitId,
          }),
      () => new ServiceError("Nama cabang sudah terdaftar.", 409),
    );

    await recordAudit(
      {
        actorId: createdById,
        action: AUDIT_ACTIONS.BRANCH_CREATE,
        entityType: AUDIT_ENTITY_TYPES.BRANCH,
        entityId: branch.id,
        reason: "Tambah cabang baru",
        before: {},
        after: {
          name: branch.name,
          address: branch.address,
          businessUnitId: branch.businessUnitId,
          isActive: true,
        },
      },
      tx,
    );

    return branch;
  });
}

/**
 * Ganti daftar staff yang boleh bergabung ke shift cabang. Staff yang sedang
 * ikut shift tidak dikeluarkan; daftar ini hanya dicek saat bergabung.
 */
async function saveJoinStaff(
  tx: DbExecutor,
  branchId: string,
  joinStaffIds: string[],
) {
  const listNames = () =>
    tx
      .select({ name: users.name })
      .from(branchJoinStaff)
      .innerJoin(users, eq(users.id, branchJoinStaff.staffId))
      .where(eq(branchJoinStaff.branchId, branchId))
      .orderBy(users.name)
      .then((rows) => rows.map((row) => row.name));

  const ids = [...new Set(joinStaffIds)];
  if (ids.length > 0) {
    const found = await tx
      .select({ id: users.id })
      .from(users)
      .where(inArray(users.id, ids));
    if (found.length !== ids.length) {
      throw new ServiceError("Ada staff yang tidak ditemukan.", 400, {
        joinStaffIds: "Muat ulang halaman lalu pilih lagi",
      });
    }
  }
  const before = await listNames();
  await tx.delete(branchJoinStaff).where(eq(branchJoinStaff.branchId, branchId));
  if (ids.length > 0) {
    await tx
      .insert(branchJoinStaff)
      .values(ids.map((staffId) => ({ branchId, staffId })));
  }
  return { before, after: await listNames() };
}

/** Atur jam operasional satu cabang dan toleransi terlambatnya. */
export async function updateBranchHours(
  id: string,
  input: z.infer<typeof branchHoursSchema>,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const columns = {
      id: branches.id,
      name: branches.name,
      openTime: branches.openTime,
      closeTime: branches.closeTime,
      lateToleranceMin: branches.lateToleranceMin,
    };
    const rows = await tx
      .select(columns)
      .from(branches)
      .where(
        input.toleranceForAll
          ? or(eq(branches.id, id), eq(branches.isActive, true))
          : eq(branches.id, id),
      )
      .orderBy(branches.id)
      .for("update");
    if (!rows.some((row) => row.id === id)) {
      throw new ServiceError("Cabang tidak ditemukan.", 404);
    }
    for (const { id: branchId, ...before } of rows) {
      const after = {
        ...before,
        ...(branchId === id
          ? {
              openTime: input.hours?.openTime ?? null,
              closeTime: input.hours?.closeTime ?? null,
            }
          : {}),
        lateToleranceMin: input.lateToleranceMin,
      };
      if (JSON.stringify(after) === JSON.stringify(before)) continue;
      await tx
        .update(branches)
        .set({ ...after, updatedAt: new Date() })
        .where(eq(branches.id, branchId));
      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.BRANCH_UPDATE,
          entityType: AUDIT_ENTITY_TYPES.BRANCH,
          entityId: branchId,
          reason: "Atur jam operasional dan toleransi terlambat",
          before,
          after,
        },
        tx,
      );
    }
  });
}

/** Ubah cabang. Cabang yang masih dipakai shift berjalan tidak boleh dinonaktifkan. */
export async function updateBranch(
  id: string,
  input: BranchUpdateInput,
  actorId: string,
) {
  if (!input.isActive && (await hasOpenShift(id))) {
    throw new ServiceError(
      "Cabang masih dipakai pada shift berjalan. Tutup shift dulu sebelum menonaktifkan cabang.",
      409,
    );
  }
  if (await isBranchNameTaken(input.name, id)) throw nameTaken();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select({
        name: branches.name,
        address: branches.address,
        businessUnitId: branches.businessUnitId,
        isActive: branches.isActive,
        openTime: branches.openTime,
        closeTime: branches.closeTime,
      })
      .from(branches)
      .where(eq(branches.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Cabang tidak ditemukan.", 404);
    }

    // Unit usaha lama boleh tetap dipakai walau sudah nonaktif; unit baru
    // wajib ada dan aktif.
    let nextBusinessUnitId = existing.businessUnitId;
    if (
      input.businessUnitId &&
      input.businessUnitId !== existing.businessUnitId
    ) {
      const unit = await resolveBusinessUnit(tx, input.businessUnitId, true);
      nextBusinessUnitId = unit.id;
    }

    const [branch] = await onUniqueViolation(
      () =>
        tx
          .update(branches)
          .set({
            name: input.name,
            address: input.address || null,
            businessUnitId: nextBusinessUnitId,
            isActive: input.isActive,
            ...(input.hours === undefined
              ? {}
              : {
                  openTime: input.hours?.openTime ?? null,
                  closeTime: input.hours?.closeTime ?? null,
                }),
            updatedAt: new Date(),
          })
          .where(eq(branches.id, id))
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
            businessUnitId: branches.businessUnitId,
            isActive: branches.isActive,
            openTime: branches.openTime,
            closeTime: branches.closeTime,
          }),
      nameTaken,
    );
    const joinStaff = input.joinStaffIds
      ? await saveJoinStaff(tx, id, input.joinStaffIds)
      : null;

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.BRANCH_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.BRANCH,
        entityId: id,
        reason: "Ubah data cabang",
        before: joinStaff
          ? { ...existing, joinStaff: joinStaff.before }
          : existing,
        after: {
          name: branch.name,
          address: branch.address,
          businessUnitId: branch.businessUnitId,
          isActive: branch.isActive,
          openTime: branch.openTime,
          closeTime: branch.closeTime,
          ...(joinStaff ? { joinStaff: joinStaff.after } : {}),
        },
      },
      tx,
    );

    return branch;
  });
}
