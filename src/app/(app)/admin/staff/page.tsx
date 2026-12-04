import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { assignableRolesFor } from "@/lib/permissions";
import { getStaffList } from "@/queries";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = {
  title: "Kelola pengguna",
};

export default async function StaffPage() {
  const user = await requirePermission("users:manage_staff");
  const staff = await getStaffList(user.role, user.permissions);
  return (
    <StaffManager
      initialStaff={staff}
      currentUserId={user.id}
      currentUserRole={user.role}
      assignableRoles={assignableRolesFor(user.role, user.permissions)}
    />
  );
}
