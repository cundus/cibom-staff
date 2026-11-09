import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { getActiveShift } from "@/lib/queries";

export default async function ShiftIndexPage() {
  const user = await requireStaff();
  const activeShift = await getActiveShift(user.id);
  redirect(activeShift ? "/shift/pos" : "/shift/open");
}
