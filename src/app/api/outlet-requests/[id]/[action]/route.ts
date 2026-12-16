import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission, requireApiPermissions } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import {
  isUuid,
  kitchenRequestReasonSchema,
  outletDeliveryReceiveSchema,
  outletRequestResolveSchema,
  outletRequestSendSchema,
} from "@/lib/validation";
import { deliveryDiscrepancyNotification } from "@/services/admin-notifications";
import {
  receiveOutletDelivery,
  rejectOutletRequest,
  resolveOutletDiscrepancy,
  sendOutletRequest,
  voidOutletRequest,
} from "@/services/outlet-requests";

const ACTIONS = ["send", "reject", "void", "resolve", "receive"] as const;
type Action = (typeof ACTIONS)[number];

/** Kirim dan batal kirim ikut mengubah alokasi dagangan, jadi butuh dua izin. */
function authorize(action: Action) {
  if (action === "receive") return requireApiPermission("shift:operate");
  if (action === "send" || action === "void") {
    return requireApiPermissions(["inventory:manage", "approvals:manage"]);
  }
  return requireApiPermission("inventory:manage");
}

export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string; action: string }> },
) {
  const params = await context.params;
  const action = ACTIONS.find((item) => item === params.action);
  if (!action) return apiError("Aksi tidak dikenal.", 404);

  const auth = await authorize(action);
  if (auth.error) return auth.error;
  const { id } = params;
  if (!isUuid(id)) return apiError("Permintaan tidak ditemukan.", 404);

  const body = await readJson(request);
  const actorId = auth.user.id;
  try {
    if (action === "send") {
      const parsed = outletRequestSendSchema.safeParse(body);
      if (!parsed.success) {
        return validationError(parsed.error, "Periksa kembali jumlah kiriman.");
      }
      return NextResponse.json({
        request: await sendOutletRequest(id, parsed.data, actorId),
      });
    }
    if (action === "resolve") {
      const parsed = outletRequestResolveSchema.safeParse(body);
      if (!parsed.success) {
        return validationError(parsed.error, "Pilih keputusan selisih.");
      }
      return NextResponse.json({
        request: await resolveOutletDiscrepancy(id, parsed.data, actorId),
      });
    }
    if (action === "receive") {
      const parsed = outletDeliveryReceiveSchema.safeParse(body);
      if (!parsed.success || parsed.data.requestId !== id) {
        return apiError("Periksa kembali jumlah barang yang diterima.", 400);
      }
      const received = await receiveOutletDelivery(parsed.data, actorId);
      notifyAdmins(auth.user, () => deliveryDiscrepancyNotification(id));
      return NextResponse.json({ request: received });
    }

    const parsed = kitchenRequestReasonSchema.safeParse(body);
    if (!parsed.success) {
      return validationError(parsed.error, "Periksa kembali alasannya.");
    }
    const run = action === "reject" ? rejectOutletRequest : voidOutletRequest;
    return NextResponse.json({
      request: await run(id, parsed.data.reason, actorId),
    });
  } catch (error) {
    return handleRouteError(error);
  }
});
