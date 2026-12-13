import { desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { staffRegistrations, users } from "@/db/schema";
import type { Role } from "@/lib/permissions";

export type StaffRegistrationStatus =
  (typeof staffRegistrations.status.enumValues)[number];

export type StaffRegistrationItem = {
  id: string;
  name: string;
  phone: string;
  email: string;
  status: StaffRegistrationStatus;
  assignedRole: Role | null;
  createdUserId: string | null;
  reviewedById: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string;
  updatedAt: string;
};

const reviewer = alias(users, "staff_registration_reviewer");

/**
 * Seluruh pendaftaran karyawan untuk halaman verifikasi Admin/Owner. Baris
 * `PENDING` selalu di atas agar antrian mudah diproses, lalu terbaru dulu.
 */
export async function getStaffRegistrations(): Promise<
  StaffRegistrationItem[]
> {
  const rows = await db
    .select({
      id: staffRegistrations.id,
      name: staffRegistrations.name,
      phone: staffRegistrations.phone,
      email: staffRegistrations.email,
      status: staffRegistrations.status,
      assignedRole: staffRegistrations.assignedRole,
      createdUserId: staffRegistrations.createdUserId,
      reviewedById: staffRegistrations.reviewedById,
      reviewedByName: reviewer.name,
      reviewedAt: staffRegistrations.reviewedAt,
      rejectionReason: staffRegistrations.rejectionReason,
      createdAt: staffRegistrations.createdAt,
      updatedAt: staffRegistrations.updatedAt,
    })
    .from(staffRegistrations)
    .leftJoin(reviewer, eq(reviewer.id, staffRegistrations.reviewedById))
    .orderBy(
      sql`case when ${staffRegistrations.status} = 'PENDING' then 0 else 1 end`,
      desc(staffRegistrations.createdAt),
    );

  return rows.map((row) => ({
    ...row,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}
