import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser, requireApiUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { branchSchema } from "@/lib/validation";
import { getBranchOptions } from "@/queries/branches";
import { refreshMasterData } from "@/queries/master-cache";
import { createBranch } from "@/services/branches";

/** Tambah master langsung hanya untuk Admin/Owner; staff memakai pengajuan (H08). */
const MASTER_ONLY_MESSAGE =
  "Hanya Admin/Owner yang bisa menambah master langsung. Gunakan fitur Ajukan ke Admin.";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const user = auth.user;

  if (!hasPermission(user.role, "master:manage", user.permissions)) {
    return apiError(MASTER_ONLY_MESSAGE, 403);
  }

  const parsed = branchSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa nama dan alamat cabang.");
  }

  try {
    const branch = await createBranch(parsed.data, user.id);
    refreshMasterData();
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
