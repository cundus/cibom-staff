import { and, eq, inArray } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import { materialUnits } from "@/db/schema";
import type {
  materialUnitSchema,
  materialUnitUpdateSchema,
} from "@/lib/validation";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type MaterialUnitInput = z.infer<typeof materialUnitSchema>;
type MaterialUnitUpdateInput = z.infer<typeof materialUnitUpdateSchema>;

const NAME_TAKEN = "Satuan ini sudah ada di daftar.";

const RETURNING = {
  id: materialUnits.id,
  name: materialUnits.name,
  isActive: materialUnits.isActive,
};

export async function createMaterialUnit(
  input: MaterialUnitInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [unit] = await onUniqueViolation(
      () =>
        tx
          .insert(materialUnits)
          .values({ name: input.name, createdById: actorId })
          .returning(RETURNING),
      () => new ServiceError(NAME_TAKEN, 409, { name: NAME_TAKEN }),
    );

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.MATERIAL_UNIT_CREATE,
        entityType: AUDIT_ENTITY_TYPES.MATERIAL_UNIT,
        entityId: unit.id,
        reason: "Tambah satuan barang",
        before: {},
        after: { name: unit.name, isActive: unit.isActive },
      },
      tx,
    );
    return unit;
  });
}

/** Satuan nonaktif hilang dari pilihan; barang yang sudah memakainya tetap. */
export async function setMaterialUnitActive(
  id: string,
  input: MaterialUnitUpdateInput,
  actorId: string,
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select(RETURNING)
      .from(materialUnits)
      .where(eq(materialUnits.id, id))
      .for("update")
      .limit(1);
    if (!existing) throw new ServiceError("Satuan tidak ditemukan.", 404);

    const [unit] = await tx
      .update(materialUnits)
      .set({ isActive: input.isActive })
      .where(eq(materialUnits.id, id))
      .returning(RETURNING);

    await recordAudit(
      {
        actorId,
        action: AUDIT_ACTIONS.MATERIAL_UNIT_UPDATE,
        entityType: AUDIT_ENTITY_TYPES.MATERIAL_UNIT,
        entityId: id,
        reason: input.isActive
          ? "Aktifkan satuan barang"
          : "Nonaktifkan satuan barang",
        before: { name: existing.name, isActive: existing.isActive },
        after: { name: unit.name, isActive: unit.isActive },
      },
      tx,
    );
    return unit;
  });
}

/** Tolak satuan di luar daftar aktif. String kosong berarti belum diketahui. */
export async function assertMaterialUnitsActive(
  executor: DbExecutor,
  units: { purchaseUnit?: string; usageUnit?: string },
) {
  const entries = Object.entries(units).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  if (entries.length === 0) return;

  const rows = await executor
    .select({ name: materialUnits.name })
    .from(materialUnits)
    .where(
      and(
        eq(materialUnits.isActive, true),
        inArray(
          materialUnits.name,
          entries.map(([, name]) => name),
        ),
      ),
    );
  const known = new Set(rows.map((row) => row.name));
  const invalid = entries.find(([, name]) => !known.has(name));
  if (invalid) {
    const message = `Satuan "${invalid[1]}" tidak ada di daftar satuan aktif.`;
    throw new ServiceError(message, 400, { [invalid[0]]: message });
  }
}
