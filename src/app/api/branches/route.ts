import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser, requireApiPermission } from "@/lib/auth";
import { branchSchema } from "@/lib/validation";
import { getBranchOptions } from "@/queries/branches";
import { createBranch } from "@/services/branches";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("master:manage");
  if (auth.error) return auth.error;
  const user = auth.user;

  const parsed = branchSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa nama dan alamat cabang.");
  }

  try {
    const branch = await createBranch(parsed.data, user.id);
    return NextResponse.json({ branch }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});

export const GET = withRouteErrors(async function GET() {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  try {
    return NextResponse.json({ branches: await getBranchOptions() });
  } catch (error) {
    return handleRouteError(error);
  }
});
