import { NextResponse } from "next/server";
import {
  apiError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiOwner } from "@/lib/auth";
import { employeeLinkSchema } from "@/lib/employees";
import { isUuid } from "@/lib/validation";
import { deleteEmployee, linkEmployeeAccount } from "@/services/employees";

type Context = { params: Promise<{ id: string }> };

/** Tautkan atau lepas akun. Khusus owner. */
export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: Context,
) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Data karyawan tidak ditemukan.", 404);
  const parsed = employeeLinkSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);

  await linkEmployeeAccount(id, parsed.data.userId, auth.user.id);
  return NextResponse.json({ ok: true });
});

/** Hapus data yang salah isi. Khusus owner. */
export const DELETE = withRouteErrors(async function DELETE(
  _request: Request,
  context: Context,
) {
  const auth = await requireApiOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Data karyawan tidak ditemukan.", 404);

  await deleteEmployee(id, auth.user.id);
  return NextResponse.json({ ok: true });
});
