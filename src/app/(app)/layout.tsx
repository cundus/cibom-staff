import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";
import { getPendingNavBadges } from "@/queries/nav-badges";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  if (user.mustChangePassword) redirect("/ganti-password");
  const navBadges = await getPendingNavBadges(user.role, user.permissions);

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        permissions: user.permissions,
      }}
      navBadges={navBadges}
      todayLabel={formatDate(new Date(), {
        weekday: "short",
        day: "numeric",
        month: "short",
      })}
    >
      {children}
    </AppShell>
  );
}
