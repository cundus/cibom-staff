import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getActiveShiftId } from "@/queries";

export default async function ShiftIndexPage() {
  const user = await requirePermission("shift:operate");
  const activeShiftId = await getActiveShiftId(user.id);
  redirect(activeShiftId ? "/shift/pos" : "/shift/open");
}
