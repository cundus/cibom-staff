import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { branchSchema } from "@/lib/validation";
import { getBranchOptions } from "@/queries/branches";
import { createBranch } from "@/services/branches";

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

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
}

export async function GET() {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  try {
    return NextResponse.json({ branches: await getBranchOptions() });
  } catch (error) {
    return handleRouteError(error);
  }
}
