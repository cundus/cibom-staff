import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { businessUnitSchema } from "@/lib/validation";
import { listBusinessUnits } from "@/queries/business-units";
import { refreshMasterData } from "@/queries/master-cache";
import { createBusinessUnit } from "@/services/business-units";

export const GET = withRouteErrors(async function GET() {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const businessUnits = await listBusinessUnits();
  return NextResponse.json({ businessUnits });
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;

  const parsed = businessUnitSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali data unit usaha.");
  }

  try {
    const businessUnit = await createBusinessUnit(
      parsed.data,
      auth.user.id,
    );
    refreshMasterData();
    return NextResponse.json({ businessUnit }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
