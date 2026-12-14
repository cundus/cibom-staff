import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { materialUnitSchema } from "@/lib/validation";
import { createMaterialUnit } from "@/services/material-units";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiAnyPermission([
    "inventory:manage",
    "inventory:master",
  ]);
  if (auth.error) return auth.error;

  const parsed = materialUnitSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali nama satuan.");
  }

  try {
    const unit = await createMaterialUnit(parsed.data, auth.user.id);
    return NextResponse.json({ unit }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
