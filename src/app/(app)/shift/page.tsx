import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getActiveShift } from "@/queries";

export default async function ShiftIndexPage() {
  const user = await requirePermission("shift:operate");
  const activeShift = await getActiveShift(user.id);
  redirect(activeShift ? "/shift/pos" : "/shift/open");
}
