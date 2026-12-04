import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { USER_ROLES } from "@/lib/permissions";
import { rolePermissionsUpdateSchema } from "@/lib/validation";
import {
  resetRolePermissions,
  updateRolePermissions,
} from "@/services/role-permissions";

const roleSchema = z.enum(USER_ROLES);

type RouteContext = { params: Promise<{ role: string }> };

export const PATCH = withRouteErrors(async function PATCH(
  request: Request,
  context: RouteContext,
) {
  const auth = await requireApiPermission("roles:manage");
  if (auth.error) return auth.error;
  const actor = auth.user;

  const parsedRole = roleSchema.safeParse((await context.params).role);
  if (!parsedRole.success) {
    return apiError("Role tidak dikenal.", 400);
  }

  const parsed = rolePermissionsUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali pilihan hak akses.");
  }

  try {
    const result = await updateRolePermissions(
      parsedRole.data,
      parsed.data.permissions,
      { id: actor.id, role: actor.role },
    );
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});

export const DELETE = withRouteErrors(async function DELETE(
  _request: Request,
  context: RouteContext,
) {
  const auth = await requireApiPermission("roles:manage");
  if (auth.error) return auth.error;
  const actor = auth.user;

  const parsedRole = roleSchema.safeParse((await context.params).role);
  if (!parsedRole.success) {
    return apiError("Role tidak dikenal.", 400);
  }

  try {
    const result = await resetRolePermissions(parsedRole.data, {
      id: actor.id,
      role: actor.role,
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});
