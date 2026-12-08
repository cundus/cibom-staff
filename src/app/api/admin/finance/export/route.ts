import { apiError, handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { isUuid } from "@/lib/validation";
import {
  buildFinanceExportCsv,
  FINANCE_EXPORT_TYPES,
  type FinanceExportType,
} from "@/services/finance";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Ekspor CSV laba rugi kasar (`type=profit-loss`) atau buku kas (`entries`). */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("finance:view");
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const today = jakartaDateKey();
  const fromKey = url.searchParams.get("from") ?? today;
  const toKey = url.searchParams.get("to") ?? today;
  const branchId = url.searchParams.get("branchId");
  const businessUnitId = url.searchParams.get("businessUnitId");
  const type = (url.searchParams.get("type") ?? "profit-loss") as FinanceExportType;

  if (!FINANCE_EXPORT_TYPES.includes(type)) {
    return apiError("Jenis ekspor keuangan tidak dikenal.", 400);
  }
  if (!DATE_KEY.test(fromKey) || !DATE_KEY.test(toKey)) {
    return apiError("Format tanggal tidak valid.", 400);
  }

  try {
    const csv = await buildFinanceExportCsv(type, {
      fromKey,
      toKey,
      branchId: isUuid(branchId) ? branchId : undefined,
      businessUnitId: isUuid(businessUnitId) ? businessUnitId : undefined,
    });
    return new Response(csv.content, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${csv.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return handleRouteError(error);
  }
});
