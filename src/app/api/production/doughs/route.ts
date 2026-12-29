import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { doughBatchCreateSchema } from "@/lib/validation";
import { createDoughBatch } from "@/services/production-batches";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;

  const parsed = doughBatchCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali catatan adonan.");
  }

  try {
    const result = await createDoughBatch(parsed.data, auth.user.id);
    // Biaya tidak dikirim: staf dapur belum tentu boleh melihat HPP.
    return NextResponse.json({ id: result.id }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
