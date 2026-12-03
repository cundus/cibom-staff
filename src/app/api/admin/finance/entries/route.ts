import { NextResponse } from "next/server";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { jakartaDateKey } from "@/lib/format";
import { financeEntrySchema, isUuid } from "@/lib/validation";
import { createFinanceEntry } from "@/services/finance";
import {
  listFinanceEntries,
  type FinanceEntryStatus,
  type FinanceEntryType,
} from "@/queries/finance";

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function parsePage(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export const GET = withRouteErrors(async function GET(request: Request) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const url = new URL(request.url);
  const today = jakartaDateKey();
  const fromKey = url.searchParams.get("from") ?? today;
  const toKey = url.searchParams.get("to") ?? today;
  if (!DATE_KEY.test(fromKey) || !DATE_KEY.test(toKey)) {
    return apiError("Format tanggal tidak valid.", 400);
  }

  const rawType = url.searchParams.get("type");
  const rawStatus = url.searchParams.get("status");
  const type: FinanceEntryType | undefined =
    rawType === "INCOME" || rawType === "EXPENSE" ? rawType : undefined;
  const status: FinanceEntryStatus | undefined =
    rawStatus === "ACTIVE" || rawStatus === "VOID" ? rawStatus : undefined;
  const branchId = url.searchParams.get("branchId");

  try {
    const result = await listFinanceEntries({
      fromKey,
      toKey,
      branchId: isUuid(branchId) ? branchId : undefined,
      type,
      status,
      page: parsePage(url.searchParams.get("page"), 1),
      pageSize: parsePage(url.searchParams.get("pageSize"), 20),
    });
    return NextResponse.json(result);
  } catch (error) {
    return handleRouteError(error);
  }
});

/** Catat pemasukan/pengeluaran umum baru. */
export const POST = withRouteErrors(async function POST(request: Request) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const parsed = financeEntrySchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return validationError(parsed.error, "Periksa data transaksi keuangan.");
  }

  try {
    const entry = await createFinanceEntry(parsed.data, admin.id);
    return NextResponse.json({ entry }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
