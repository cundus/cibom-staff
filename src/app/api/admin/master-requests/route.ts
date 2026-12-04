import { NextResponse } from "next/server";
import { handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiPermissions } from "@/lib/auth";
import {
  listMasterRequests,
  type MasterRequestStatus,
  type MasterRequestType,
} from "@/queries/master-requests";

const STATUSES: readonly MasterRequestStatus[] = [
  "PENDING",
  "APPROVED",
  "REJECTED",
];
const TYPES: readonly MasterRequestType[] = ["PRODUCT", "BRANCH"];

function isStatus(value: string | null): value is MasterRequestStatus {
  return value !== null && (STATUSES as readonly string[]).includes(value);
}

function isType(value: string | null): value is MasterRequestType {
  return value !== null && (TYPES as readonly string[]).includes(value);
}

/** Antrian & riwayat pengajuan master untuk Admin/Owner (H08). */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermissions(["approvals:manage", "master:manage"]);
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const statusParam = url.searchParams.get("status");
  const typeParam = url.searchParams.get("type");

  try {
    const requests = await listMasterRequests({
      status: isStatus(statusParam) ? statusParam : undefined,
      type: isType(typeParam) ? typeParam : undefined,
    });
    return NextResponse.json({ requests });
  } catch (error) {
    return handleRouteError(error);
  }
});
