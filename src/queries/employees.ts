import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { employees, users } from "@/db/schema";

/** Data pribadi karyawan. Hanya untuk halaman yang dijaga `requireOwner`. */
export async function listEmployees() {
  const rows = await db
    .select({
      employee: employees,
      account: { id: users.id, name: users.name, username: users.username },
    })
    .from(employees)
    .leftJoin(users, eq(users.id, employees.userId))
    .orderBy(asc(employees.fullName));
  return rows.map(({ employee, account }) => ({
    ...employee,
    createdAt: employee.createdAt.toISOString(),
    updatedAt: employee.updatedAt.toISOString(),
    account,
  }));
}

export type EmployeeRow = Awaited<ReturnType<typeof listEmployees>>[number];

/** Akun aktif untuk ditautkan ke data karyawan. */
export async function listLinkableAccounts() {
  return db
    .select({
      id: users.id,
      name: users.name,
      username: users.username,
      email: users.email,
      phone: users.phone,
      role: users.role,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));
}

export type LinkableAccount = Awaited<
  ReturnType<typeof listLinkableAccounts>
>[number];
