import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import { branches, businessUnits } from "@/db/schema";
import type { branchSchema, branchUpdateSchema } from "@/lib/validation";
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

/** Ubah cabang. Cabang yang masih dipakai shift berjalan tidak boleh dinonaktifkan. */
export async function updateBranch(
  id: string,
  input: BranchUpdateInput,
  actorId: string,
) {
  if (!input.isActive && (await hasOpenShift({ branchId: id }))) {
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
            updatedAt: new Date(),
          })
          .where(eq(branches.id, id))
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
            businessUnitId: branches.businessUnitId,
            isActive: branches.isActive,
          }),
      nameTaken,
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.BRANCH_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.BRANCH,
        entityId: id,
        reason: "Ubah data cabang",
        before: existing,
        after: {
          name: branch.name,
          address: branch.address,
          businessUnitId: branch.businessUnitId,
          isActive: branch.isActive,
        },
      },
      tx,
    );

    return branch;
  });
}
