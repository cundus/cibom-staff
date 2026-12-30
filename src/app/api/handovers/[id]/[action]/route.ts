import { NextResponse } from "next/server";
import {
  apiError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { notifyStaff } from "@/lib/notify-staff";
import {
  handoverConfirmSchema,
  handoverDisputeSchema,
  handoverReviseSchema,
  isUuid,
} from "@/lib/validation";
import {
  handoverConfirmedNotification,
  handoverUncheckedNotification,
  handoverWrittenNotification,
} from "@/services/handover-notifications";
import {
  cancelHandover,
  confirmHandover,
  disputeHandover,
  reviseHandover,
} from "@/services/handovers";
import { scheduleMoveNotification } from "@/services/schedules";

/** Ubah, setujui, laporkan beda, atau batalkan satu serah terima. */
export const POST = withRouteErrors(async function POST(
  request: Request,
  context: { params: Promise<{ id: string; action: string }> },
) {
  const auth = await requireApiAnyPermission([
    "shift:operate",
    "handover:manage",
  ]);
  if (auth.error) return auth.error;
  const { user } = auth;
  const { id, action } = await context.params;
  if (!isUuid(id)) return apiError("Serah terima tidak ditemukan.", 404);
  const body = await readJson(request);

  switch (action) {
    case "revise": {
      const parsed = handoverReviseSchema.safeParse(body);
      if (!parsed.success) return validationError(parsed.error);
      const { move } = await reviseHandover(id, parsed.data, user);
      notifyStaff(() => handoverWrittenNotification(id));
      notifyAdmins(user, async () => scheduleMoveNotification(move));
      break;
    }
    case "confirm": {
      const parsed = handoverConfirmSchema.safeParse(body);
      if (!parsed.success) return validationError(parsed.error);
      await confirmHandover(id, parsed.data.version, user);
      notifyStaff(() => handoverConfirmedNotification(id, user.id));
      break;
    }
    case "dispute": {
      const parsed = handoverDisputeSchema.safeParse(body);
      if (!parsed.success) return validationError(parsed.error);
      await disputeHandover(id, parsed.data.note, user);
      notifyAdmins(user, () => handoverUncheckedNotification(id));
      break;
    }
    case "cancel":
      await cancelHandover(id, user);
      break;
    default:
      return apiError("Aksi tidak dikenal.", 404);
  }
  return NextResponse.json({ ok: true });
});
