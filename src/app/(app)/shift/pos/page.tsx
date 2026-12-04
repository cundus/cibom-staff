import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getActiveExpenseCategoryOptions, getActiveShift } from "@/queries";
import { PosScreen } from "./pos-screen";

export const metadata: Metadata = {
  title: "Kasir shift",
};

export default async function PosPage() {
  const user = await requirePermission("shift:operate");
  const [activeShift, expenseCategories] = await Promise.all([
    getActiveShift(user.id),
    getActiveExpenseCategoryOptions(),
  ]);
  if (!activeShift) redirect("/shift/open");

  return (
    <PosScreen
      initialShift={activeShift}
      staffName={user.name}
      expenseCategories={expenseCategories}
    />
  );
}
