import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { assignableRolesFor } from "@/lib/permissions";
import { getStaffList, getStaffRegistrations } from "@/queries";
import { StaffManager } from "./staff-manager";

export const metadata: Metadata = {
  title: "Kelola pengguna",
};

export default async function StaffPage() {
  const user = await requirePermission("users:manage_staff");
  const [staff, registrations] = await Promise.all([
    getStaffList(user.role, user.permissions),
    getStaffRegistrations(),
  ]);
  return (
    <StaffManager
      initialStaff={staff}
      initialRegistrations={registrations}
      currentUserId={user.id}
      currentUserRole={user.role}
      assignableRoles={assignableRolesFor(user.role, user.permissions)}
    />
  );
}
