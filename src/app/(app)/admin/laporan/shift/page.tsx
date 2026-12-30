import type { Metadata } from "next";
import Link from "next/link";
import { CalendarRange, Scale } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { Avatar } from "@/components/ui/avatar";
import { AllocationAnomalyBadges } from "@/components/allocation-anomaly-badges";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { ReportDetailPage } from "@/components/report-page";
import { requirePermission } from "@/lib/auth";
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatRupiah, formatTime } from "@/lib/format";
import { listReportShifts, REPORT_SHIFT_SORT_KEYS } from "@/queries";
import { cn } from "@/lib/utils";
import {
  getReportContext,
  parseShiftListFilter,
  type ShiftStatusParam,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Riwayat shift · Laporan",
};

const PATHNAME = "/admin/laporan/shift";

type ShiftRow = Awaited<ReturnType<typeof listReportShifts>>["rows"][number];

const columns: DataTableColumn<ShiftRow>[] = [
  {
    id: "openedAt",
    header: "Waktu",
    sortKey: "openedAt",
    sortFirst: "desc",
    cell: (shift) => (
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-semibold">
          {formatDate(shift.openedAt, { day: "numeric", month: "short", year: "numeric" })}
          <Badge
            tone={shift.status === "OPEN" ? "warning" : "success"}
            className="px-1.5 py-0.5 text-xs"
          >
            {shift.status === "OPEN" ? "Aktif" : "Selesai"}
          </Badge>
          {shift.reopenCount > 0 ? (
            <ReversalBadge
              kind="reopened"
              count={shift.reopenCount}
              className="px-1.5 py-0.5 text-xs"
            />
          ) : null}
          <AllocationAnomalyBadges
            isFallbackAllocation={shift.isFallbackAllocation}
            handoverUnconfirmed={shift.handoverUnconfirmed}
            allocationStatus={shift.allocationStatus}
            allocationHasDiscrepancy={shift.allocationHasDiscrepancy}
            cashToQrisChangeCount={shift.cashToQrisChangeCount}
          />
        </p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {formatTime(shift.openedAt)}
          {shift.closedAt ? `–${formatTime(shift.closedAt)}` : " · berjalan"}
          <span className="sm:hidden"> · {shift.staffName}</span>
        </p>
      </div>
    ),
  },
  {
    id: "staffName",
    header: "Staff",
    sortKey: "staffName",
    hideBelow: "sm",
    cell: (shift) => (
      <span className="flex items-center gap-1.5">
        <Avatar name={shift.staffName} size="sm" />
        <span className="truncate font-medium">{shift.staffName}</span>
      </span>
    ),
  },
  {
    id: "branchName",
    header: "Cabang",
    sortKey: "branchName",
    hideBelow: "md",
    cell: (shift) => shift.branchName,
  },
  {
    id: "totalSales",
    header: "Omzet",
    sortKey: "totalSales",
    sortFirst: "desc",
    align: "right",
    cell: (shift) => (
      <>
        <span className="font-bold">{formatRupiah(shift.totalSales)}</span>
        <span className="block text-xs text-muted-foreground">
          {shift.totalTransactions} trx
        </span>
      </>
    ),
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    sortKey: "totalExpenses",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (shift) => (
      <span className={cn(shift.totalExpenses === 0 && "text-muted-foreground")}>
        {formatRupiah(shift.totalExpenses)}
      </span>
    ),
  },
  {
    id: "netSales",
    header: "Setelah pengeluaran",
    sortKey: "netSales",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (shift) => <span className="font-semibold">{formatRupiah(shift.netSales)}</span>,
  },
  {
    id: "cashDifference",
    header: "Selisih kas",
    sortKey: "cashDifference",
    align: "right",
    cell: (shift) =>
      shift.cashDifference === null ? (
        <span className="text-muted-foreground">
          {shift.status === "CLOSED" ? "Belum diisi" : "—"}
        </span>
      ) : (
        <span
          className={cn(
            "font-semibold",
            shift.cashDifference === 0 ? "text-leaf" : "text-[#a0710a]",
          )}
        >
          {formatRupiah(shift.cashDifference)}
        </span>
      ),
  },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const STATUS_TABS: { label: string; value: ShiftStatusParam | null }[] = [
  { label: "Semua", value: null },
  { label: "Aktif", value: "aktif" },
  { label: "Selesai", value: "selesai" },
];

export default async function ReportShiftsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: REPORT_SHIFT_SORT_KEYS,
    defaultSort: { key: "openedAt", dir: "desc" },
  });
  const shiftFilter = parseShiftListFilter({
    status: firstValue(params.status),
    selisih: firstValue(params.selisih),
  });
  const { rows, total } = await listReportShifts(
    { ...context.filters, ...shiftFilter },
    state,
  );
  const pillClass = (active: boolean) =>
    cn(
      "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
      active ? "bg-espresso text-white" : "text-muted-foreground hover:text-ink",
    );

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Riwayat shift"
      description="Total sepanjang shift, berdasarkan tanggal buka shift. Klik baris untuk melihat detail shift."
      context={context}
      exportType="shift"
      extraParams={{
        status: shiftFilter.statusParam,
        selisih: shiftFilter.varianceOnly ? "1" : undefined,
      }}
    >
      <DataTable
        title="Semua shift"
        description={`${total} shift pada periode ini${shiftFilter.varianceOnly ? " dengan selisih kas" : ""}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-full border border-line bg-white p-0.5">
              {STATUS_TABS.map((tab) => {
                const active = (shiftFilter.statusParam ?? null) === tab.value;
                return (
                  <Link
                    key={tab.label}
                    href={tableHref(PATHNAME, params, {
                      status: tab.value,
                      [state.keys.page]: null,
                    })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={pillClass(active)}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
            <Link
              href={tableHref(PATHNAME, params, {
                selisih: shiftFilter.varianceOnly ? null : "1",
                [state.keys.page]: null,
              })}
              scroll={false}
              aria-pressed={shiftFilter.varianceOnly}
              className={cn(
                "flex items-center gap-1 rounded-full border border-line bg-white",
                pillClass(Boolean(shiftFilter.varianceOnly)),
              )}
            >
              <Scale className="size-3" />
              Ada selisih
            </Link>
          </div>
        }
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(shift) => shift.id}
        getRowHref={(shift) => `/shifts/${shift.id}`}
        search={{ placeholder: "Cari nama staff atau cabang" }}
        showPageSize
        empty={{
          icon: <CalendarRange className="size-5" />,
          title: "Tidak ada shift",
          description: shiftFilter.varianceOnly
            ? "Tidak ada shift dengan selisih kas pada periode dan filter ini."
            : "Belum ada shift pada periode dan filter ini.",
        }}
      />
    </ReportDetailPage>
  );
}
