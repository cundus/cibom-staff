import { eq, sql } from "drizzle-orm";
import type { z } from "zod";
import { db, type DbExecutor } from "@/db";
import {
  branches,
  businessUnits,
  masterRequests,
  products,
  type MasterRequestBranchPayload,
  type MasterRequestPayload,
  type MasterRequestProductPayload,
} from "@/db/schema";
import type {
  masterRequestCreateSchema,
  masterRequestReviewSchema,
} from "@/lib/validation";
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, recordAudit } from "./audit";
import { onUniqueViolation, ServiceError } from "./errors";

type MasterRequestCreateInput = z.infer<typeof masterRequestCreateSchema>;
type MasterRequestReviewInput = z.infer<typeof masterRequestReviewSchema>;

/** Pastikan unit usaha produk ada; `null` berarti produk bersama. */
async function resolveProductBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | null | undefined,
) {
  if (!businessUnitId) return null;
  const [unit] = await executor
    .select({ id: businessUnits.id })
    .from(businessUnits)
    .where(eq(businessUnits.id, businessUnitId))
    .limit(1);
  if (!unit) {
    throw new ServiceError("Unit usaha tidak ditemukan.", 400, {
      businessUnitId: "Pilih unit usaha yang valid",
    });
  }
  return unit.id;
}

/** Cabang wajib punya unit usaha aktif; tanpa pilihan dipakai CIMOL. */
async function resolveBranchBusinessUnit(
  executor: DbExecutor,
  businessUnitId: string | null | undefined,
) {
  const [unit] = await executor
    .select({
      id: businessUnits.id,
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
  if (!unit.isActive) {
    throw new ServiceError("Unit usaha tidak aktif.", 400, {
      businessUnitId: "Pilih unit usaha yang aktif",
    });
  }
  return unit.id;
}

/** Susun payload yang disimpan di `master_requests.payload`. */
async function payloadFromInput(
  input: MasterRequestCreateInput,
  executor: DbExecutor,
): Promise<MasterRequestPayload> {
  if (input.type === "PRODUCT") {
    const businessUnitId = await resolveProductBusinessUnit(
      executor,
      input.businessUnitId,
    );
    return {
      name: input.name,
      category: input.category,
      sellPrice: input.sellPrice,
      businessUnitId,
      ...(input.note ? { note: input.note } : {}),
    };
  }

  const businessUnitId = await resolveBranchBusinessUnit(
    executor,
    input.businessUnitId,
  );
  return {
    name: input.name,
    ...(input.address ? { address: input.address } : {}),
    businessUnitId,
    ...(input.note ? { note: input.note } : {}),
  };
}

function typeLabel(type: "PRODUCT" | "BRANCH") {
  return type === "PRODUCT" ? "produk" : "cabang";
}

/**
 * Staff mengajukan produk/cabang baru. Pengajuan selalu `PENDING`; record
 * master baru hanya dibuat saat Admin menyetujui (H08).
 */
export async function createMasterRequest(
  input: MasterRequestCreateInput,
  requestedById: string,
) {
  return db.transaction(async (tx) => {
    const payload = await payloadFromInput(input, tx);

    const [request] = await tx
      .insert(masterRequests)
      .values({
        type: input.type,
        payload,
        requestedById,
      })
      .returning();

    await recordAudit(
      {
        actorId: requestedById,
        action: AUDIT_ACTIONS.MASTER_REQUEST_CREATE,
        entityType: AUDIT_ENTITY_TYPES.MASTER_REQUEST,
        entityId: request.id,
        reason: `Ajukan ${typeLabel(input.type)} baru: ${payload.name}`,
        before: {},
        after: {
          type: input.type,
          status: "PENDING",
          ...payload,
        },
      },
      tx,
    );

    return request;
  });
}

/**
 * Admin menyetujui atau menolak pengajuan master. Baris pengajuan dikunci
 * (`FOR UPDATE`) agar dua admin tidak memproses pengajuan yang sama; semua
 * mutasi & audit log berada dalam satu transaksi.
 */
export async function reviewMasterRequest(
  requestId: string,
  input: MasterRequestReviewInput,
  reviewedById: string,
) {
  return db.transaction(async (tx) => {
    const [request] = await tx
      .select()
      .from(masterRequests)
      .where(eq(masterRequests.id, requestId))
      .for("update")
      .limit(1);

    if (!request) {
      throw new ServiceError("Pengajuan master tidak ditemukan.", 404);
    }
    if (request.status !== "PENDING") {
      throw new ServiceError(
        "Pengajuan ini sudah diproses. Muat ulang halaman untuk melihat status terbaru.",
        409,
      );
    }

    const reviewedAt = new Date();

    if (input.decision === "REJECTED") {
      const note = input.note?.trim() ?? "";
      if (note.length < 3) {
        throw new ServiceError(
          "Tulis alasan penolakan minimal 3 karakter.",
          400,
          { note: "Tulis alasan penolakan minimal 3 karakter" },
        );
      }

      const [updated] = await tx
        .update(masterRequests)
        .set({
          status: "REJECTED",
          reviewedById,
          reviewedAt,
          reviewNote: note,
        })
        .where(eq(masterRequests.id, requestId))
        .returning();

      await recordAudit(
        {
          actorId: reviewedById,
          action: AUDIT_ACTIONS.MASTER_REQUEST_REJECT,
          entityType: AUDIT_ENTITY_TYPES.MASTER_REQUEST,
          entityId: request.id,
          reason: `Tolak pengajuan ${typeLabel(request.type)}: ${note}`,
          before: {
            status: "PENDING",
            type: request.type,
            payload: request.payload,
          },
          after: { status: "REJECTED", reviewNote: note },
        },
        tx,
      );

      return { request: updated };
    }

    if (request.type === "PRODUCT") {
      const payload = request.payload as MasterRequestProductPayload;
      const name = (input.name ?? payload.name).trim();
      const category = input.category ?? payload.category;
      const sellPrice = input.sellPrice ?? payload.sellPrice;
      const hpp = input.hpp ?? 0;
      const businessUnitId = await resolveProductBusinessUnit(
        tx,
        input.businessUnitId !== undefined
          ? input.businessUnitId
          : payload.businessUnitId,
      );

      if (name.length < 2) {
        throw new ServiceError("Nama produk minimal 2 karakter.", 400, {
          name: "Nama produk minimal 2 karakter",
        });
      }
      if (sellPrice < 0 || hpp < 0) {
        throw new ServiceError("Harga dan HPP tidak boleh negatif.", 400);
      }

      const [product] = await onUniqueViolation(
        () =>
          tx
            .insert(products)
            .values({
              name,
              category,
              sellPrice,
              hpp,
              businessUnitId,
              createdById: reviewedById,
            })
            .returning({
              id: products.id,
              name: products.name,
              category: products.category,
              sellPrice: products.sellPrice,
              hpp: products.hpp,
              businessUnitId: products.businessUnitId,
            }),
        () =>
          new ServiceError(
            "Nama produk sudah dipakai. Koreksi nama sebelum menyetujui.",
            409,
            { name: "Nama produk sudah dipakai." },
          ),
      );

      await recordAudit(
        {
          actorId: reviewedById,
          action: AUDIT_ACTIONS.PRODUCT_CREATE,
          entityType: AUDIT_ENTITY_TYPES.PRODUCT,
          entityId: product.id,
          reason: "Buat produk dari pengajuan master",
          before: {},
          after: {
            name: product.name,
            category: product.category,
            sellPrice: product.sellPrice,
            hpp: product.hpp,
            businessUnitId: product.businessUnitId,
            isActive: true,
          },
        },
        tx,
      );

      const [updated] = await tx
        .update(masterRequests)
        .set({
          status: "APPROVED",
          payload: { ...payload, businessUnitId },
          reviewedById,
          reviewedAt,
          reviewNote: input.note ?? null,
          createdEntityId: product.id,
        })
        .where(eq(masterRequests.id, requestId))
        .returning();

      await recordAudit(
        {
          actorId: reviewedById,
          action: AUDIT_ACTIONS.MASTER_REQUEST_APPROVE,
          entityType: AUDIT_ENTITY_TYPES.MASTER_REQUEST,
          entityId: request.id,
          reason: `Setujui pengajuan produk: ${product.name}`,
          before: {
            status: "PENDING",
            type: request.type,
            payload: request.payload,
          },
          after: {
            status: "APPROVED",
            productId: product.id,
            name: product.name,
            category: product.category,
            sellPrice: product.sellPrice,
            hpp: product.hpp,
            businessUnitId: product.businessUnitId,
            reviewNote: input.note ?? null,
          },
        },
        tx,
      );

      return { request: updated, product };
    }

    const payload = request.payload as MasterRequestBranchPayload;
    const name = (input.name ?? payload.name).trim();
    const address = input.address ?? payload.address ?? null;
    const businessUnitId = await resolveBranchBusinessUnit(
      tx,
      input.businessUnitId ?? payload.businessUnitId,
    );

    if (name.length < 2) {
      throw new ServiceError("Nama cabang minimal 2 karakter.", 400, {
        name: "Nama cabang minimal 2 karakter",
      });
    }

    const [branch] = await onUniqueViolation(
      () =>
        tx
          .insert(branches)
          .values({
            name,
            address,
            businessUnitId,
            createdById: reviewedById,
          })
          .returning({
            id: branches.id,
            name: branches.name,
            address: branches.address,
            businessUnitId: branches.businessUnitId,
          }),
      () =>
        new ServiceError(
          "Nama cabang sudah terdaftar. Koreksi nama sebelum menyetujui.",
          409,
          { name: "Nama cabang sudah terdaftar." },
        ),
    );

    await recordAudit(
      {
        actorId: reviewedById,
        action: AUDIT_ACTIONS.BRANCH_CREATE,
        entityType: AUDIT_ENTITY_TYPES.BRANCH,
        entityId: branch.id,
        reason: "Buat cabang dari pengajuan master",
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

    const [updated] = await tx
      .update(masterRequests)
      .set({
        status: "APPROVED",
        payload: { ...payload, businessUnitId },
        reviewedById,
        reviewedAt,
        reviewNote: input.note ?? null,
        createdEntityId: branch.id,
      })
      .where(eq(masterRequests.id, requestId))
      .returning();

    await recordAudit(
      {
        actorId: reviewedById,
        action: AUDIT_ACTIONS.MASTER_REQUEST_APPROVE,
        entityType: AUDIT_ENTITY_TYPES.MASTER_REQUEST,
        entityId: request.id,
        reason: `Setujui pengajuan cabang: ${branch.name}`,
        before: {
          status: "PENDING",
          type: request.type,
          payload: request.payload,
        },
        after: {
          status: "APPROVED",
          branchId: branch.id,
          name: branch.name,
          address: branch.address,
          businessUnitId: branch.businessUnitId,
          reviewNote: input.note ?? null,
        },
      },
      tx,
    );

    return { request: updated, branch };
  });
}
