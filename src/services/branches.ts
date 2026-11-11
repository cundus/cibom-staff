import { eq } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { branches } from "@/db/schema";
import type { branchSchema, branchUpdateSchema } from "@/lib/validation";
import { branchExists, isBranchNameTaken } from "@/queries/branches";
import { hasOpenShift } from "@/queries/shifts";
import { onUniqueViolation, ServiceError } from "./errors";

type BranchInput = z.infer<typeof branchSchema>;
type BranchUpdateInput = z.infer<typeof branchUpdateSchema>;

const NAME_TAKEN = "Nama cabang sudah dipakai.";
const nameTaken = () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Tambah cabang baru (boleh oleh staff saat buka shift maupun admin). */
export async function createBranch(input: BranchInput, createdById: string) {
  const [branch] = await onUniqueViolation(
    () =>
      db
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
  return branch;
}

/** Ubah cabang. Cabang yang masih dipakai shift berjalan tidak boleh dinonaktifkan. */
export async function updateBranch(id: string, input: BranchUpdateInput) {
  if (!(await branchExists(id))) {
    throw new ServiceError("Cabang tidak ditemukan.", 404);
  }
  if (!input.isActive && (await hasOpenShift({ branchId: id }))) {
    throw new ServiceError(
      "Cabang masih dipakai pada shift berjalan. Tutup shift dulu sebelum menonaktifkan cabang.",
      409,
    );
  }
  if (await isBranchNameTaken(input.name, id)) throw nameTaken();

  const [branch] = await onUniqueViolation(
    () =>
      db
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
  return branch;
}
