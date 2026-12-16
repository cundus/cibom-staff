import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { notifyAdmins } from "@/lib/notify-admins";
import { kitchenRequestCreateSchema } from "@/lib/validation";
import { kitchenRequestNotification } from "@/services/admin-notifications";
import { createKitchenRequest } from "@/services/kitchen-requests";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiPermission("production:operate");
  if (auth.error) return auth.error;

  const parsed = kitchenRequestCreateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa kembali permintaan barang.");
  }
  try {
    const created = await createKitchenRequest(parsed.data, auth.user.id);
    notifyAdmins(auth.user, () => kitchenRequestNotification(created.id));
    return NextResponse.json({ request: created }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
