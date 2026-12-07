import { and, eq, ne, sql } from "drizzle-orm";
import type { z } from "zod";
import { db } from "@/db";
import { paymentMethods } from "@/db/schema";
import type {
  paymentMethodCreateSchema,
  paymentMethodUpdateSchema,
} from "@/lib/validation";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { isUniqueViolation, ServiceError } from "./errors";

type CreateInput = z.infer<typeof paymentMethodCreateSchema>;
type UpdateInput = z.infer<typeof paymentMethodUpdateSchema>;

export async function createPaymentMethod(
  input: CreateInput,
  actorId: string,
) {
  const isCash = input.kind === "CASH";
  const values = {
    code: input.code,
    name: input.name,
    kind: input.kind,
    requireProofPhoto: isCash ? false : input.requireProofPhoto,
    requireReference: isCash ? false : input.requireReference,
    accountInfo: input.accountInfo ?? null,
    feePercentBps: input.feePercentBps,
    sortOrder: input.sortOrder,
    isSystem: false,
    isActive: input.isActive,
  };

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(paymentMethods)
        .values(values)
        .returning();

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.PAYMENT_METHOD_CREATE,
          entityType: AUDIT_ENTITY_TYPES.PAYMENT_METHOD,
          entityId: created.id,
          reason: `Menambahkan metode pembayaran ${created.name} (${created.code})`,
          before: {},
          after: {
            code: created.code,
            name: created.name,
            kind: created.kind,
            requireProofPhoto: created.requireProofPhoto,
            requireReference: created.requireReference,
            accountInfo: created.accountInfo,
            feePercentBps: created.feePercentBps,
            sortOrder: created.sortOrder,
            isActive: created.isActive,
          },
        },
        tx,
      );

      return created;
    });
  } catch (error) {
    if (isUniqueViolation(error, "payment_methods_code_unique")) {
      throw new ServiceError("Kode metode pembayaran sudah dipakai.", 409, {
        code: "Gunakan kode unik lain",
      });
    }
    throw error;
  }
}

export async function updatePaymentMethod(
  id: string,
  input: UpdateInput,
  actorId: string,
) {
  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(paymentMethods)
        .where(eq(paymentMethods.id, id))
        .for("update")
        .limit(1);

      if (!existing) {
        throw new ServiceError("Metode pembayaran tidak ditemukan.", 404);
      }

      if (existing.isSystem) {
        if (input.code !== undefined && input.code !== existing.code) {
          throw new ServiceError(
            "Kode metode bawaan sistem tidak dapat diubah.",
            400,
            { code: "Kode metode bawaan terkunci" },
          );
        }
        if (input.kind !== undefined && input.kind !== existing.kind) {
          throw new ServiceError(
            "Tipe metode bawaan sistem tidak dapat diubah.",
            400,
            { kind: "Tipe metode bawaan terkunci" },
          );
        }
      }

      const nextIsActive = input.isActive ?? existing.isActive;
      if (existing.isActive && !nextIsActive) {
        const [otherActive] = await tx
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(paymentMethods)
          .where(
            and(
              eq(paymentMethods.isActive, true),
              ne(paymentMethods.id, existing.id),
            ),
          );
        if ((otherActive?.count ?? 0) === 0) {
          throw new ServiceError(
            "Minimal harus ada satu metode pembayaran yang aktif.",
            409,
          );
        }
      }

      const nextKind = input.kind ?? existing.kind;
      const isCash = nextKind === "CASH";

      const patch = {
        code: input.code ?? existing.code,
        name: input.name ?? existing.name,
        kind: nextKind,
        requireProofPhoto: isCash
          ? false
          : (input.requireProofPhoto ?? existing.requireProofPhoto),
        requireReference: isCash
          ? false
          : (input.requireReference ?? existing.requireReference),
        accountInfo:
          input.accountInfo !== undefined
            ? input.accountInfo
            : existing.accountInfo,
        feePercentBps: input.feePercentBps ?? existing.feePercentBps,
        sortOrder: input.sortOrder ?? existing.sortOrder,
        isActive: nextIsActive,
        updatedAt: new Date(),
      };

      const [updated] = await tx
        .update(paymentMethods)
        .set(patch)
        .where(eq(paymentMethods.id, id))
        .returning();

      await recordAudit(
        {
          actorId,
          action: AUDIT_ACTIONS.PAYMENT_METHOD_UPDATE,
          entityType: AUDIT_ENTITY_TYPES.PAYMENT_METHOD,
          entityId: updated.id,
          reason: `Memperbarui metode pembayaran ${updated.name} (${updated.code})`,
          before: {
            code: existing.code,
            name: existing.name,
            kind: existing.kind,
            requireProofPhoto: existing.requireProofPhoto,
            requireReference: existing.requireReference,
            accountInfo: existing.accountInfo,
            feePercentBps: existing.feePercentBps,
            sortOrder: existing.sortOrder,
            isActive: existing.isActive,
          },
          after: {
            code: updated.code,
            name: updated.name,
            kind: updated.kind,
            requireProofPhoto: updated.requireProofPhoto,
            requireReference: updated.requireReference,
            accountInfo: updated.accountInfo,
            feePercentBps: updated.feePercentBps,
            sortOrder: updated.sortOrder,
            isActive: updated.isActive,
          },
        },
        tx,
      );

      return updated;
    });
  } catch (error) {
    if (isUniqueViolation(error, "payment_methods_code_unique")) {
      throw new ServiceError("Kode metode pembayaran sudah dipakai.", 409, {
        code: "Gunakan kode unik lain",
      });
    }
    throw error;
  }
}
