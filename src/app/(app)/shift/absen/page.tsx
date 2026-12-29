import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getPendingAttendance } from "@/queries";
import { AttendanceForm } from "./attendance-form";

export const metadata: Metadata = {
  title: "Absen",
};

export default async function AttendancePage() {
  const user = await requirePermission("shift:operate");
  const pending = await getPendingAttendance(user.id);
  if (!pending) redirect("/shift");
  return (
    <AttendanceForm
      key={`${pending.shiftId}-${pending.kind}`}
      shiftId={pending.shiftId}
      kind={pending.kind}
      branchName={pending.branchName}
    />
  );
}
