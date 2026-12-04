import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readIdempotencyKey,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { isUuid, shiftExpenseSchema } from "@/lib/validation";
import { addShiftExpense } from "@/services/shifts";

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireApiPermission("shift:operate");
  if (auth.error) return auth.error;
  const user = auth.user;

  const { id: shiftId } = await context.params;
  if (!isUuid(shiftId)) return apiError("Shift tidak ditemukan.", 404);
  const parsed = shiftExpenseSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error);
  const idempotencyKey = readIdempotencyKey(
    request,
    parsed.data.idempotencyKey,
  );

  try {
    const result = await addShiftExpense(
      shiftId,
      user.id,
      parsed.data,
      idempotencyKey,
    );
    return NextResponse.json(
      { expense: result.expense },
      {
        status: result.replayed ? 200 : 201,
        headers: result.replayed
          ? { "Idempotency-Replayed": "true" }
          : undefined,
      },
    );
  } catch (error) {
    return handleRouteError(error);
  }
});
