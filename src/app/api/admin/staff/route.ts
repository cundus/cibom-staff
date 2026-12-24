import { NextResponse } from "next/server";
import { handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { staffCreateSchema } from "@/lib/validation";
import { refreshMasterData } from "@/queries/master-cache";
import { createStaff } from "@/services/staff";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("users:manage_staff");
  if (auth.error) return auth.error;
  const admin = auth.user;

  const parsed = staffCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data akun staff.");

  try {
    const staff = await createStaff(parsed.data, {
      id: admin.id,
      role: admin.role,
      permissions: admin.permissions,
    });
    refreshMasterData();
    return NextResponse.json({ staff }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
