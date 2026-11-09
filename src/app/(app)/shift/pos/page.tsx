import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getActiveShift } from "@/lib/queries";
import { PosScreen } from "./pos-screen";

export const metadata: Metadata = {
  title: "Kasir shift",
};

export default async function PosPage() {
  const user = await requireStaff();
  const activeShift = await getActiveShift(user.id);
  if (!activeShift) redirect("/shift/open");

  return (
    <PosScreen
      initialShift={activeShift}
      staffName={user.name}
    />
  );
}
