import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, restockRejectSchema } from "@/lib/validation";
import { rejectRestockRequest } from "@/services/restock";

/** Admin menolak request restock staff dengan alasan wajib (H05). */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("approvals:manage");
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Request restock tidak ditemukan.", 404);

  const parsed = restockRejectSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Tulis alasan penolakan request.");
  }

  try {
    const restockRequest = await rejectRestockRequest(
      id,
      parsed.data,
      auth.user.id,
    );
    return NextResponse.json({ restockRequest });
  } catch (error) {
    return handleRouteError(error);
  }
});
