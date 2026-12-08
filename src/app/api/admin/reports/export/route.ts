import { apiError, handleRouteError, withRouteErrors } from "@/lib/api";
import { requireApiPermission } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { isUuid } from "@/lib/validation";
import { PAYMENT_METHODS, type PaymentMethod } from "@/queries/reports";
import {
  buildReportCsv,
  CASH_VIEWS,
  parseExpenseListFilter,
  parseShiftListFilter,
  parseTransactionListFilter,
  REPORT_EXPORT_TYPES,
  type ReportExportType,
} from "@/services/reports";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parseYear(value: string | null) {
  const year = Number(value);
  return Number.isInteger(year) && year >= 2000 && year <= 2100 ? year : undefined;
}

export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiPermission("reports:view");
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const today = jakartaDateKey();
  const fromKey = url.searchParams.get("from") ?? today;
  const toKey = url.searchParams.get("to") ?? today;
  const branchId = url.searchParams.get("branchId");
  const staffId = url.searchParams.get("staffId");
  const businessUnitId = url.searchParams.get("businessUnitId");
  const type = (url.searchParams.get("type") ?? "keuangan") as ReportExportType;
  const method = url.searchParams.get("method") as PaymentMethod | null;

  if (!REPORT_EXPORT_TYPES.includes(type)) {
    return apiError("Jenis ekspor tidak dikenal.", 400);
  }

  if (!DATE_KEY.test(fromKey) || !DATE_KEY.test(toKey)) {
    return apiError("Format tanggal tidak valid.", 400);
  }

  try {
    const csv = await buildReportCsv(
      type,
      {
        fromKey,
        toKey,
        branchId: isUuid(branchId) ? branchId : undefined,
        staffId: isUuid(staffId) ? staffId : undefined,
        businessUnitId: isUuid(businessUnitId) ? businessUnitId : undefined,
      },
      {
        paymentMethod:
          method && PAYMENT_METHODS.includes(method) ? method : undefined,
        transaction: parseTransactionListFilter({
          method,
          qris: url.searchParams.get("qris"),
          tanpaRef: url.searchParams.get("tanpaRef"),
        }),
        shift: parseShiftListFilter({
          status: url.searchParams.get("status"),
          selisih: url.searchParams.get("selisih"),
        }),
        stockPerBranch: url.searchParams.get("per") === "cabang",
        cashView: CASH_VIEWS.find((v) => v === url.searchParams.get("lihat")),
        year: parseYear(url.searchParams.get("tahun")),
        expense: parseExpenseListFilter({
          status: url.searchParams.get("status"),
          kategori: url.searchParams.get("kategori"),
          anomali: url.searchParams.get("anomali"),
        }),
      },
    );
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
