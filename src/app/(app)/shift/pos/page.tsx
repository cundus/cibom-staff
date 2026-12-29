import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AttendanceReminder } from "@/components/attendance-reminder";
import { requirePermission } from "@/lib/auth";
import {
  getActiveShift,
  getActiveShiftVersion,
  getLastClosedShift,
  getPendingRestocksForShift,
  toCashierShift,
} from "@/queries";
import {
  getCachedExpenseCategories,
  getCachedPaymentMethods,
  getCachedProductOptions,
} from "@/queries/master-cache";
import { listOutletMaterials } from "@/queries/outlet-requests";
import { PosScreen } from "./pos-screen";

export const metadata: Metadata = {
  title: "Kasir shift",
};

const TEAMMATE_CLOSE_WINDOW_MS = 15 * 60 * 1000;

export default async function PosPage() {
  const user = await requirePermission("shift:operate");
  // Penanda dibaca sebelum datanya: bila ada catatan yang masuk di antaranya,
  // pengecekan berikutnya melihat penanda berbeda dan memuat ulang.
  const version = await getActiveShiftVersion(user.id);
  const [activeShift, expenseCategories, paymentMethods] = await Promise.all([
    getActiveShift(user.id),
    getCachedExpenseCategories(),
    getCachedPaymentMethods(),
  ]);
  if (!activeShift) {
    // Teman baru saja menutup shift saat layar kasir ini masih terbuka.
    const last = await getLastClosedShift(user.id);
    const closedByTeammate =
      last?.closedAt &&
      last.closedById !== user.id &&
      new Date().getTime() - new Date(last.closedAt).getTime() <
        TEAMMATE_CLOSE_WINDOW_MS;
    redirect(closedByTeammate ? `/shifts/${last.id}?closed=1` : "/shift/open");
  }

  const [pendingRestocks, products, materials] = await Promise.all([
    getPendingRestocksForShift(activeShift.id, user.id),
    getCachedProductOptions(activeShift.branch.businessUnitId),
    listOutletMaterials(),
  ]);

  return (
    <>
      <AttendanceReminder
        staffId={user.id}
        className="mx-4 mt-4 sm:mx-6 lg:mx-8"
      />
      <PosScreen
        initialShift={toCashierShift(activeShift)}
        version={version}
        staffId={user.id}
        expenseCategories={expenseCategories}
        paymentMethods={paymentMethods}
        pendingRestocks={pendingRestocks}
        products={products}
        materials={materials}
      />
    </>
  );
}
