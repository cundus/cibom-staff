import type { Metadata } from "next";
import { requireOwner } from "@/lib/auth";
import { listEmployees, listLinkableAccounts } from "@/queries/employees";
import { EmployeeManager } from "./employee-manager";

export const metadata: Metadata = {
  title: "Data karyawan",
};

export default async function EmployeesPage() {
  await requireOwner();
  const [employees, accounts] = await Promise.all([
    listEmployees(),
    listLinkableAccounts(),
  ]);
  return <EmployeeManager employees={employees} accounts={accounts} />;
}
