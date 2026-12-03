import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { branches } from "@/db/schema";
import type { branchSchema, branchUpdateSchema } from "@/lib/validation";
import { isBranchNameTaken } from "@/queries/branches";
import { hasOpenShift } from "@/queries/shifts";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type BranchInput = z.infer<typeof branchSchema>;
type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;

const NAME_TAKEN = "Nama cabang sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Tambah cabang baru (boleh oleh staff saat buka shift maupun admin). */
export async function createBranch(input: BranchInput, createdById: string) {
  return db.transaction(async (tx) => {
    const [branch] = await onUniqueViolation(
      () =>
        tx
          .insert(branches)
          .values({
            name: input.name,
            address: input.address || null,
            createdById,
          })
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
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
        isActive: branches.isActive,
      })
      .from(branches)
      .where(eq(branches.id, id))
      .for("update")
      .limit(1);
    if (!existing) {
      throw new ServiceError("Cabang tidak ditemukan.", 404);
    }

    const [branch] = await onUniqueViolation(
      () =>
        tx
          .update(branches)
          .set({
            name: input.name,
            address: input.address || null,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(branches.id, id))
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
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
          isActive: branch.isActive,
        },
      },
      tx,
    );

    return branch;
  });
}
