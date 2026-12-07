import { and, eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { branches, businessUnits, shifts } from "@/db/schema";
import type {
  businessUnitSchema,
  businessUnitUpdateSchema,
} from "@/lib/validation";
import {
  isBusinessUnitCodeTaken,
  isBusinessUnitNameTaken,
} from "@/queries/business-units";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type BusinessUnitInput = z.infer<typeof businessUnitSchema>;
type BusinessUnitUpdateInput = z.infer<typeof businessUnitUpdateSchema>;

const CODE_TAKEN = "Kode unit usaha sudah dipakai.";
const NAME_TAKEN = "Nama unit usaha sudah dipakai.";

const codeTaken = () =>
  new ServiceError(CODE_TAKEN, 409, { code: CODE_TAKEN });
const nameTaken = () =>
  new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN });

/** Tambah unit usaha baru dan catat audit dalam transaksi yang sama. */
export async function createBusinessUnit(
  input: BusinessUnitInput,
  actorId: string,
) {
  if (await isBusinessUnitCodeTaken(input.code)) throw codeTaken();
  if (await isBusinessUnitNameTaken(input.name)) throw nameTaken();

  return db.transaction(async (tx) => {
    const [created] = await onUniqueViolation(
      () =>
        tx
          .insert(businessUnits)
          .values({
            code: input.code,
            name: input.name,
            sortOrder: input.sortOrder,
            createdById: actorId,
          })
          .returning(),
      () => new ServiceError("Kode atau nama unit usaha sudah dipakai.", 409),
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.BUSINESS_UNIT_CREATE,
        entityType: AUDIT_ENTITY_TYPES.BUSINESS_UNIT,
        entityId: created.id,
        reason: `Menambahkan unit usaha ${created.name} (${created.code})`,
        before: {},
        after: {
          code: created.code,
          name: created.name,
          isActive: created.isActive,
          sortOrder: created.sortOrder,
        },
      },
      tx,
    );

    return created;
  });
}

/**
 * Ubah unit usaha. Unit tidak boleh dinonaktifkan selama masih punya cabang
 * aktif atau shift berjalan agar operasional tidak terputus.
 */
export async function updateBusinessUnit(
  id: string,
  input: BusinessUnitUpdateInput,
  actorId: string,
) {
  if (await isBusinessUnitCodeTaken(input.code, id)) throw codeTaken();
  if (await isBusinessUnitNameTaken(input.name, id)) throw nameTaken();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(businessUnits)
      .where(eq(businessUnits.id, id))
      .for("update")
      .limit(1);

    if (!existing) {
      throw new ServiceError("Unit usaha tidak ditemukan.", 404);
    }

    if (existing.isActive && !input.isActive) {
      const [activeBranches] = await tx
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(branches)
        .where(
          and(
            eq(branches.businessUnitId, id),
            eq(branches.isActive, true),
          ),
        );
      if ((activeBranches?.count ?? 0) > 0) {
        throw new ServiceError(
          "Unit usaha masih memiliki cabang aktif. Nonaktifkan cabangnya dulu sebelum menonaktifkan unit usaha.",
          409,
        );
      }

      const [openShifts] = await tx
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(shifts)
        .innerJoin(branches, eq(branches.id, shifts.branchId))
        .where(
          and(eq(branches.businessUnitId, id), eq(shifts.status, "OPEN")),
        );
      if ((openShifts?.count ?? 0) > 0) {
        throw new ServiceError(
          "Masih ada shift berjalan di unit usaha ini. Tutup shift dulu sebelum menonaktifkan unit usaha.",
          409,
        );
      }
    }

    const [updated] = await onUniqueViolation(
      () =>
        tx
          .update(businessUnits)
          .set({
            code: input.code,
            name: input.name,
            sortOrder: input.sortOrder,
            isActive: input.isActive,
            updatedAt: new Date(),
          })
          .where(eq(businessUnits.id, id))
          .returning(),
      () => new ServiceError("Kode atau nama unit usaha sudah dipakai.", 409),
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.BUSINESS_UNIT_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.BUSINESS_UNIT,
        entityId: updated.id,
        reason: `Memperbarui unit usaha ${updated.name} (${updated.code})`,
        before: {
          code: existing.code,
          name: existing.name,
          isActive: existing.isActive,
          sortOrder: existing.sortOrder,
        },
        after: {
          code: updated.code,
          name: updated.name,
          isActive: updated.isActive,
          sortOrder: updated.sortOrder,
        },
      },
      tx,
    );

    return updated;
  });
}
