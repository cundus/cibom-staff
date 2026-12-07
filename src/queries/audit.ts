import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, users } from "@/db/schema";
import { SYSTEM_ACTOR_FILTER } from "@/lib/audit-filters";
import { jakartaRange } from "@/lib/format";
import { likePattern } from "./shared";

export type AuditLogRow = {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
};

export type AuditLogListFilters = {
  fromKey?: string;
  toKey?: string;
  action?: string;
  entityType?: string;
  actorId?: string;
  q?: string;
  pageSize: number;
  offset: number;
};

export type AuditActorOption = {
  id: string;
  name: string;
};

function buildAuditWhere(filters: Omit<AuditLogListFilters, "pageSize" | "offset">) {
  const clauses: SQL[] = [];
  if (filters.fromKey) {
    clauses.push(
      gte(auditLogs.createdAt, jakartaRange(filters.fromKey, filters.fromKey).from),
    );
  }
  if (filters.toKey) {
    clauses.push(
      lte(auditLogs.createdAt, jakartaRange(filters.toKey, filters.toKey).to),
    );
  }
  if (filters.action) {
    clauses.push(eq(auditLogs.action, filters.action));
  }
  if (filters.entityType) {
    clauses.push(eq(auditLogs.entityType, filters.entityType));
  }
  if (filters.actorId === SYSTEM_ACTOR_FILTER) {
    clauses.push(isNull(auditLogs.actorId));
  } else if (filters.actorId) {
    clauses.push(eq(auditLogs.actorId, filters.actorId));
  }
  if (filters.q) {
    const pattern = likePattern(filters.q);
    clauses.push(
      or(
        ilike(auditLogs.reason, pattern),
        ilike(auditLogs.entityId, pattern),
        ilike(users.name, pattern),
        ilike(auditLogs.action, pattern),
        ilike(auditLogs.entityType, pattern),
      )!,
    );
  }
  return clauses.length > 0 ? and(...clauses) : undefined;
}

/** Daftar audit log ber-filter dan ber-paging untuk halaman admin. */
export async function listAuditLogs(
  filters: AuditLogListFilters,
): Promise<{ rows: AuditLogRow[]; total: number }> {
  const where = buildAuditWhere(filters);

  const [rows, [countRow]] = await Promise.all([
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        entityType: auditLogs.entityType,
        entityId: auditLogs.entityId,
        reason: auditLogs.reason,
        before: auditLogs.before,
        after: auditLogs.after,
        createdAt: auditLogs.createdAt,
        actorName: users.name,
      })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(filters.pageSize)
      .offset(filters.offset),
    db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(auditLogs)
      .leftJoin(users, eq(users.id, auditLogs.actorId))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    total: countRow?.count ?? 0,
  };
}

/** Daftar akun pelaku yang pernah tercatat di audit log untuk opsi filter. */
export async function listAuditActors(): Promise<AuditActorOption[]> {
  return db
    .selectDistinct({
      id: users.id,
      name: users.name,
    })
    .from(auditLogs)
    .innerJoin(users, eq(users.id, auditLogs.actorId))
    .orderBy(asc(users.name));
}

/** Aktivitas audit terbaru untuk halaman admin (R01). */
export async function listRecentAuditLogs(limit = 100): Promise<AuditLogRow[]> {
  const { rows } = await listAuditLogs({ pageSize: limit, offset: 0 });
  return rows;
}

export async function countAuditLogs() {
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(auditLogs);
  return row?.count ?? 0;
}
