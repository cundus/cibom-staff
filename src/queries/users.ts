import { and, desc, eq, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { shiftMembers, shifts, transactions, users } from "@/db/schema";
import {
  branchUnitCondition,
  countedTransaction,
  shiftHasMember,
} from "./shared";
import {
  canManageUserRole,
  type Permission,
  type Role,
} from "@/lib/permissions";

/**
 * Daftar semua akun (seluruh role) untuk halaman manajemen pengguna.
 * `canManage` menentukan apakah aktor boleh mengubah/mengeluarkan akun baris.
 */
export async function getStaffList(
  actorRole: Role,
  actorPermissions?: readonly Permission[],
) {
  const [rows, shiftCounts] = await Promise.all([
    db
      .select({
        id: users.id,
        name: users.name,
        username: users.username,
        email: users.email,
        phone: users.phone,
        isActive: users.isActive,
        mustChangePassword: users.mustChangePassword,
        role: users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt)),
    db
      .select({
        staffId: shiftMembers.staffId,
        totalShifts: sql<number>`count(*)`.mapWith(Number),
        // Omzet shift selesai yang dijual staff ini sendiri, supaya shift
        // bersama tidak terhitung ganda.
        totalSales:
          sql<number>`coalesce(sum(case when ${shifts.status} = 'CLOSED' then (select sum(${transactions.total}) from ${transactions} where ${transactions.shiftId} = ${shifts.id} and ${transactions.staffId} = ${shiftMembers.staffId} and ${countedTransaction}) end), 0)`.mapWith(Number),
      })
      .from(shiftMembers)
      .innerJoin(shifts, eq(shifts.id, shiftMembers.shiftId))
      .groupBy(shiftMembers.staffId),
  ]);

  const countsByStaff = new Map(
    shiftCounts.map((row) => [row.staffId, row]),
  );

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    totalShifts: countsByStaff.get(row.id)?.totalShifts ?? 0,
    totalSales: countsByStaff.get(row.id)?.totalSales ?? 0,
    canManage: canManageUserRole(actorRole, row.role, actorPermissions),
  }));
}

export type StaffMember = Awaited<ReturnType<typeof getStaffList>>[number];

/** Staff penjualan aktif yang bisa diizinkan bergabung ke shift cabang. */
export async function getJoinableStaffOptions() {
  return db
    .select({ id: users.id, name: users.name, username: users.username })
    .from(users)
    .where(and(eq(users.role, "STAFF_PENJUALAN"), eq(users.isActive, true)))
    .orderBy(users.name);
}

/** Semua akun staff (aktif & nonaktif) untuk label/filter laporan. */
export async function getStaffOptions() {
  return db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(eq(users.role, "STAFF_PENJUALAN"))
    .orderBy(users.name);
}

export async function countActiveStaff(businessUnitId?: string) {
  const clauses = [
    eq(users.role, "STAFF_PENJUALAN"),
    eq(users.isActive, true),
  ];
  if (businessUnitId) {
    clauses.push(
      sql`exists (
        select 1 from ${shifts}
        where ${shiftHasMember(users.id)}
          and ${branchUnitCondition(shifts.branchId, businessUnitId)}
      )`,
    );
  }
  const [row] = await db
    .select({ count: sql<number>`count(*)`.mapWith(Number) })
    .from(users)
    .where(and(...clauses));
  return row?.count ?? 0;
}

export async function getUserRole(id: string) {
  const [row] = await db
    .select({ id: users.id, role: users.role })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Cari akun berdasarkan username/email/HP yang sudah dinormalisasi
 * (username & email lowercase). Dipakai untuk login dan cek duplikat.
 */
export async function findUserByIdentifiers(
  identifiers: { username: string; email?: string | null; phone?: string | null },
  excludeId?: string,
) {
  const conditions = [eq(sql`lower(${users.username})`, identifiers.username)];
  if (identifiers.email) {
    conditions.push(eq(sql`lower(${users.email})`, identifiers.email));
  }
  if (identifiers.phone) {
    conditions.push(eq(users.phone, identifiers.phone));
  }

  const match = or(...conditions);
  const [row] = await db
    .select()
    .from(users)
    .where(excludeId ? and(match, ne(users.id, excludeId)) : match)
    .limit(1);

  return row ?? null;
}
