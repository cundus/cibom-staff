import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import {
  getActiveExpenseCategoryOptions,
  getActivePaymentMethods,
  getActiveShift,
  getPendingRestocksForShift,
  getProductOptions,
} from "@/queries";
import { PosScreen } from "./pos-screen";

export const metadata: Metadata = {
  title: "Kasir shift",
};

export default async function PosPage() {
  const user = await requirePermission("shift:operate");
  const [activeShift, expenseCategories, paymentMethods] = await Promise.all([
    getActiveShift(user.id),
    getActiveExpenseCategoryOptions(),
    getActivePaymentMethods(),
  ]);
  if (!activeShift) redirect("/shift/open");

  const [pendingRestocks, products] = await Promise.all([
    getPendingRestocksForShift(activeShift.id, user.id),
    getProductOptions({ businessUnitId: activeShift.branch.businessUnitId }),
  ]);

  return (
    <PosScreen
      initialShift={activeShift}
      staffName={user.name}
      expenseCategories={expenseCategories}
      paymentMethods={paymentMethods}
      pendingRestocks={pendingRestocks}
      products={products}
    />
  );
}
