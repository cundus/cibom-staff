import { NextResponse } from "next/server";
import { apiError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid } from "@/lib/validation";
import { deleteSchedule } from "@/services/schedules";

/** Hapus satu catatan jadwal. */
export const DELETE = withRouteErrors(async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("schedule:manage");
  if (auth.error) return auth.error;
  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Jadwal tidak ditemukan.", 404);
  await deleteSchedule(id, auth.user.id);
  return NextResponse.json({ ok: true });
});
