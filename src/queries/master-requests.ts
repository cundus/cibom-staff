import { and, asc, desc, eq, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import {
  businessUnits,
  masterRequests,
  users,
  type MasterRequestPayload,
} from "@/db/schema";

export type MasterRequestType = (typeof masterRequests.type.enumValues)[number];
export type MasterRequestStatus =
  (typeof masterRequests.status.enumValues)[number];

export type MasterRequestListFilters = {
  status?: MasterRequestStatus;
  type?: MasterRequestType;
  businessUnitId?: string;
};

export type MasterRequestRow = {
  id: string;
  type: MasterRequestType;
  status: MasterRequestStatus;
  payload: MasterRequestPayload;
  businessUnitId: string | null;
  businessUnitName: string | null;
  requestedById: string;
  requestedByName: string | null;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdEntityId: string | null;
  createdAt: string;
};

const requestedBy = alias(users, "master_request_requested_by");
const reviewedBy = alias(users, "master_request_reviewed_by");

/** `businessUnitId` disimpan di dalam payload JSON, bukan kolom tersendiri. */
const payloadBusinessUnitId =
  sql<string | null>`nullif(${masterRequests.payload} ->> 'businessUnitId', '')`;

const businessUnitJoin = eq(
  businessUnits.id,
  sql`nullif(${masterRequests.payload} ->> 'businessUnitId', '')::uuid`,
);

const baseSelection = {
  id: masterRequests.id,
  type: masterRequests.type,
  status: masterRequests.status,
  payload: masterRequests.payload,
  businessUnitId: payloadBusinessUnitId,
  businessUnitName: businessUnits.name,
  requestedById: masterRequests.requestedById,
  requestedByName: requestedBy.name,
  reviewedById: masterRequests.reviewedById,
  reviewedByName: reviewedBy.name,
  reviewedAt: masterRequests.reviewedAt,
  reviewNote: masterRequests.reviewNote,
  createdEntityId: masterRequests.createdEntityId,
  createdAt: masterRequests.createdAt,
};

type RawMasterRequestRow = {
  id: string;
  type: MasterRequestType;
  status: MasterRequestStatus;
  payload: MasterRequestPayload;
  businessUnitId: string | null;
  businessUnitName: string | null;
  requestedById: string;
  requestedByName: string | null;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewedAt: Date | null;
  reviewNote: string | null;
  createdEntityId: string | null;
  createdAt: Date;
};

function serializeRow(row: RawMasterRequestRow): MasterRequestRow {
  return {
    ...row,
    // Produk bersama (payload tanpa businessUnitId) diberi label eksplisit agar
    // antrian persetujuan mudah dibedakan dari unit usaha tertentu.
    businessUnitName:
      row.businessUnitName ??
      (row.type === "PRODUCT" ? "Semua Usaha" : null),
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Antrian & riwayat pengajuan master untuk Admin/Owner. Antrian `PENDING`
 * diurutkan terlama dulu; riwayat terbaru dulu.
 */
export async function listMasterRequests(
  filters: MasterRequestListFilters = {},
): Promise<MasterRequestRow[]> {
  const clauses: SQL[] = [];
  if (filters.status) {
    clauses.push(eq(masterRequests.status, filters.status));
  }
  if (filters.type) {
    clauses.push(eq(masterRequests.type, filters.type));
  }
  if (filters.businessUnitId) {
    clauses.push(
      or(
        eq(payloadBusinessUnitId, filters.businessUnitId),
        // Produk bersama (payload tanpa unit) berlaku untuk semua unit usaha.
        and(
          eq(masterRequests.type, "PRODUCT"),
          sql`${payloadBusinessUnitId} is null`,
        ),
      ) as SQL,
    );
  }

  const rows = await db
    .select(baseSelection)
    .from(masterRequests)
    .leftJoin(businessUnits, businessUnitJoin)
    .leftJoin(requestedBy, eq(requestedBy.id, masterRequests.requestedById))
    .leftJoin(reviewedBy, eq(reviewedBy.id, masterRequests.reviewedById))
    .where(clauses.length > 0 ? and(...clauses) : undefined)
    .orderBy(
      filters.status === "PENDING"
        ? asc(masterRequests.createdAt)
        : desc(masterRequests.createdAt),
    );

  return rows.map(serializeRow);
}

/** Pengajuan milik staff sendiri (opsional untuk melihat status pengajuan). */
export async function listMyMasterRequests(
  userId: string,
): Promise<MasterRequestRow[]> {
  const rows = await db
    .select(baseSelection)
    .from(masterRequests)
    .leftJoin(businessUnits, businessUnitJoin)
    .leftJoin(requestedBy, eq(requestedBy.id, masterRequests.requestedById))
    .leftJoin(reviewedBy, eq(reviewedBy.id, masterRequests.reviewedById))
    .where(eq(masterRequests.requestedById, userId))
    .orderBy(desc(masterRequests.createdAt));

  return rows.map(serializeRow);
}
