import type { Metadata } from "next";
import { KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { requirePermission } from "@/lib/auth";
import { getRoleManagementOverview } from "@/queries";
import { RoleManager } from "./role-manager";

export const metadata: Metadata = {
  title: "Hak akses & role",
};

export default async function RolePermissionPage() {
  const user = await requirePermission("roles:manage");
  const roles = await getRoleManagementOverview();

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Sistem"
        title="Hak akses & role"
        description="Atur menu dan aksi yang boleh dilakukan setiap role. Perubahan langsung berlaku untuk sidebar, halaman, dan API setelah disimpan."
        actions={
          <Badge tone="brand" className="px-2.5 py-1 text-xs">
            <KeyRound className="size-3.5" />
            {roles.length} role
          </Badge>
        }
      />

      <RoleManager
        initialRoles={roles}
        currentRole={user.role}
        currentUserName={user.name}
      />
    </div>
  );
}
