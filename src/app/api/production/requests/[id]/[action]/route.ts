import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import {
  isUuid,
  kitchenRequestReasonSchema,
  kitchenRequestSendSchema,
} from "@/lib/validation";
import {
  cancelKitchenRequest,
  rejectKitchenRequest,
  sendKitchenRequest,
  voidKitchenRequest,
} from "@/services/kitchen-requests";

/** Aksi yang hanya butuh alasan. Dapur hanya boleh membatalkan permintaannya. */
const REASON_ACTIONS = {
  cancel: { permission: "production:operate", run: cancelKitchenRequest },
  reject: { permission: "inventory:manage", run: rejectKitchenRequest },
  void: { permission: "inventory:manage", run: voidKitchenRequest },
} as const;

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string; action: string }> },
) {
  const { id, action } = await context.params;
  const reasonAction = Object.hasOwn(REASON_ACTIONS, action)
    ? REASON_ACTIONS[action as keyof typeof REASON_ACTIONS]
    : null;
  if (!reasonAction && action !== "send") {
    return apiError("Aksi tidak dikenal.", 404);
  }

  const auth = await requireApiPermission(
    reasonAction?.permission ?? "inventory:manage",
  );
  if (auth.error) return auth.error;
  if (!isUuid(id)) return apiError("Permintaan tidak ditemukan.", 404);

  const body = await readJson(request);
  try {
    if (reasonAction) {
      const parsed = kitchenRequestReasonSchema.safeParse(body);
      if (!parsed.success) {
        return validationError(parsed.error, "Periksa kembali alasannya.");
      }
      const updated = await reasonAction.run(
        id,
        parsed.data.reason,
        auth.user.id,
      );
      return NextResponse.json({ request: updated });
    }

    const parsed = kitchenRequestSendSchema.safeParse(body);
    if (!parsed.success) {
      return validationError(parsed.error, "Periksa kembali jumlah kiriman.");
    }
    const updated = await sendKitchenRequest(id, parsed.data, auth.user.id);
    return NextResponse.json({ request: updated });
  } catch (error) {
    return handleRouteError(error);
  }
});
