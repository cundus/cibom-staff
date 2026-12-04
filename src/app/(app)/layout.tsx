import { AppShell } from "@/components/app-shell";
import { requireUser } from "@/lib/auth";
import { formatDate } from "@/lib/format";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();

  return (
    <AppShell
      user={{
        id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        permissions: user.permissions,
      }}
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
