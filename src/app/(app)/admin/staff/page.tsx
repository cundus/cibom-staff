import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { getStaffList } from "@/lib/queries";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = {
  title: "Kelola staff",
};

export default async function StaffPage() {
  await requireAdmin();
  const staff = await getStaffList();
  return <StaffManager initialStaff={staff} />;
}
