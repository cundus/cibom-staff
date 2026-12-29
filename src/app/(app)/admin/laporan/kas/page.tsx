import type { Metadata } from "next";
import Link from "next/link";
import { Banknote, Calculator, Coins, Scale, TriangleAlert } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  tableHref,
  type RawSearchParams,
  type TableParamKeys,
} from "@/lib/data-table";
import { dayOffsetLabel, formatDate, formatRupiah, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { REPORT_CASH_SORT_KEYS } from "@/queries";
import {
  CASH_VIEWS,
  getCashReport,
  getCashSummaryReport,
  getReportContext,
  type CashView,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Kas & setoran · Laporan",
};

const PATHNAME = "/admin/laporan/kas";

type ShiftRow = Awaited<ReturnType<typeof getCashReport>>["rows"][number];
type SummaryRow = Awaited<ReturnType<typeof getCashSummaryReport>>[number];

function Difference({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("font-semibold", value === 0 ? "text-leaf" : "text-[#a0710a]")}>
      {formatRupiah(value)}
    </span>
  );
}

const shiftColumns: DataTableColumn<ShiftRow>[] = [
  {
    id: "openedAt",
    header: "Shift",
    sortKey: "openedAt",
    sortFirst: "desc",
    cell: (shift) => (
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-semibold">
          {formatDate(shift.openedAt, { day: "numeric", month: "short" })}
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
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {formatTime(shift.openedAt)} · {shift.staffName} · {shift.branchName}
        </p>
        {shift.settlementReceivedDate ? (
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Uang diterima</span>
            <span className="font-semibold text-ink">
              {formatDate(shift.settlementReceivedDate)}
            </span>
            <Badge
              tone={
                dayOffsetLabel(shift.openedAt, shift.settlementReceivedDate) ===
                "Hari yang sama"
                  ? "neutral"
                  : "warning"
              }
              className="px-1.5 py-0.5 text-xs"
            >
              {dayOffsetLabel(shift.openedAt, shift.settlementReceivedDate)}
            </Badge>
          </p>
        ) : null}
      </div>
    ),
  },
  {
    id: "openingCash",
    header: "Modal",
    align: "right",
    hideBelow: "lg",
    cell: (shift) => formatRupiah(shift.openingCash),
  },
  {
    id: "cashSales",
    header: "Tunai",
    sortKey: "cashSales",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (shift) => formatRupiah(shift.cashSales),
  },
  {
    id: "totalExpenses",
    header: "Pengeluaran",
    align: "right",
    hideBelow: "lg",
    cell: (shift) => (
      <span className={cn(shift.totalExpenses === 0 ? "text-muted-foreground" : "text-berry")}>
        {formatRupiah(shift.totalExpenses)}
      </span>
    ),
  },
  {
    id: "expectedCash",
    header: "Seharusnya",
    sortKey: "expectedCash",
    sortFirst: "desc",
    align: "right",
    cell: (shift) => (
      <>
        <span className="font-bold">{formatRupiah(shift.expectedCash)}</span>
        {shift.expectedMismatch ? (
          <span
            className="mt-0.5 flex items-center justify-end gap-0.5 text-xs text-berry"
            title="Kas seharusnya saat tutup shift berbeda dengan hitungan saat ini, mis. karena ada pengeluaran yang ditolak setelah shift ditutup."
          >
            <TriangleAlert className="size-3" />
            tersimpan {formatRupiah(shift.storedExpectedCash ?? 0)}
          </span>
        ) : shift.status === "OPEN" ? (
          <span className="block text-xs text-muted-foreground">berjalan</span>
        ) : null}
      </>
    ),
  },
  {
    id: "closingCash",
    header: "Dihitung",
    sortKey: "closingCash",
    sortFirst: "desc",
    align: "right",
    hideBelow: "sm",
    cell: (shift) =>
      shift.closingCash === null ? (
        <span className="text-muted-foreground">
          {shift.status === "CLOSED" ? "Belum diisi" : "—"}
        </span>
      ) : (
        formatRupiah(shift.closingCash)
      ),
  },
  {
    id: "cashDifference",
    header: "Selisih",
    sortKey: "cashDifference",
    align: "right",
    cell: (shift) => <Difference value={shift.cashDifference} />,
  },
  {
    id: "finalDifference",
    header: "Setoran & wajib",
    sortKey: "actualSettlement",
    sortFirst: "desc",
    align: "right",
    cell: (shift) => {
      if (shift.status !== "CLOSED") {
        return <span className="text-muted-foreground">—</span>;
      }
      const totalPending = shift.pendingExpenses + shift.pendingQrisSales;
      if (totalPending > 0) {
        return (
          <span className="text-sm text-[#8a6107]">
            {formatRupiah(totalPending)}
            <span className="block text-xs">menunggu cek</span>
          </span>
        );
      }
      if (shift.settlementStatus !== "VERIFIED") {
        return (
          <>
            <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
              Menunggu setor
            </Badge>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              wajib {formatRupiah(shift.finalObligation)}
            </span>
          </>
        );
      }
      return (
        <>
          <span className="font-bold">
            {formatRupiah(shift.actualSettlement ?? 0)}
          </span>
          <span
            className={cn(
              "block text-xs font-semibold",
              (shift.settlementDifference ?? 0) === 0 ? "text-leaf" : "text-berry",
            )}
          >
            {(shift.settlementDifference ?? 0) === 0
              ? "Pas sesuai wajib"
              : `Selisih ${formatRupiah(shift.settlementDifference ?? 0)}`}
          </span>
        </>
      );
    },
  },
];

const SUMMARY_SORT_KEYS = [
  "label",
  "closedCount",
  "cashSales",
  "expectedCash",
  "closingCash",
  "cashDifference",
] as const;

function summaryColumns(view: "hari" | "cabang"): DataTableColumn<SummaryRow>[] {
  return [
    {
      id: "label",
      header: view === "hari" ? "Tanggal buka" : "Cabang",
      sortKey: "label",
      sortFirst: view === "hari" ? "desc" : "asc",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-semibold">
            {view === "hari"
              ? formatDate(`${row.label}T12:00:00+07:00`, {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })
              : row.label}
          </p>
          {row.shiftCount - row.closedCount - row.incompleteCount > 0 ? (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {row.shiftCount - row.closedCount - row.incompleteCount} shift
              masih aktif (tidak dihitung)
            </p>
          ) : null}
          {row.incompleteCount > 0 ? (
            <p className="mt-0.5 text-xs text-[#8a6107]">
              {row.incompleteCount} shift uangnya belum diisi (tidak dihitung)
            </p>
          ) : null}
        </div>
      ),
    },
    {
      id: "closedCount",
      header: "Shift",
      sortKey: "closedCount",
      sortFirst: "desc",
      align: "right",
      hideBelow: "lg",
      cell: (row) => row.closedCount,
    },
    {
      id: "openingCash",
      header: "Modal",
      align: "right",
      hideBelow: "lg",
      cell: (row) => formatRupiah(row.openingCash),
    },
    {
      id: "cashSales",
      header: "Tunai",
      sortKey: "cashSales",
      sortFirst: "desc",
      align: "right",
      hideBelow: "md",
      cell: (row) => formatRupiah(row.cashSales),
    },
    {
      id: "totalExpenses",
      header: "Pengeluaran",
      align: "right",
      hideBelow: "lg",
      cell: (row) => formatRupiah(row.totalExpenses),
    },
    {
      id: "expectedCash",
      header: "Seharusnya",
      sortKey: "expectedCash",
      sortFirst: "desc",
      align: "right",
      cell: (row) => <span className="font-bold">{formatRupiah(row.expectedCash)}</span>,
    },
    {
      id: "closingCash",
      header: "Dihitung",
      sortKey: "closingCash",
      sortFirst: "desc",
      align: "right",
      hideBelow: "sm",
      cell: (row) => formatRupiah(row.closingCash),
    },
    {
      id: "cashDifference",
      header: "Selisih",
      sortKey: "cashDifference",
      align: "right",
      cell: (row) => <Difference value={row.closedCount > 0 ? row.cashDifference : null} />,
    },
    {
      id: "finalDifference",
      header: "Setoran aktual",
      align: "right",
      hideBelow: "md",
      cell: (row) => {
        if (row.closedCount === 0) {
          return <span className="text-muted-foreground">—</span>;
        }
        const totalPending = row.pendingExpenses + row.pendingQrisSales;
        if (totalPending > 0) {
          return (
            <span className="text-sm text-[#8a6107]">
              {formatRupiah(totalPending)}
              <span className="block text-xs">menunggu cek</span>
            </span>
          );
        }
        if (row.verifiedSettlementCount < row.closedCount) {
          return (
            <span className="text-sm text-[#8a6107]">
              {row.verifiedSettlementCount}/{row.closedCount} setor
              <span className="block text-xs">
                wajib {formatRupiah(row.finalObligation)}
              </span>
            </span>
          );
        }
        return (
          <>
            <span className="font-bold">{formatRupiah(row.actualSettlement)}</span>
            <span
              className={cn(
                "block text-xs font-semibold",
                (row.settlementDifference ?? 0) === 0 ? "text-leaf" : "text-berry",
              )}
            >
              {(row.settlementDifference ?? 0) === 0
                ? "Pas"
                : `Selisih ${formatRupiah(row.settlementDifference ?? 0)}`}
            </span>
          </>
        );
      },
    },
  ];
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

const VIEW_TABS: { label: string; value: CashView }[] = [
  { label: "Per shift", value: "shift" },
  { label: "Per hari", value: "hari" },
  { label: "Per cabang", value: "cabang" },
];

export default async function ReportCashPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const rawView = firstValue(params.lihat);
  const view: CashView = CASH_VIEWS.find((v) => v === rawView) ?? "shift";

  const branchSummary = await getCashSummaryReport(context.filters, "cabang");
  const totals = branchSummary.reduce(
    (sum, row) => ({
      closedCount: sum.closedCount + row.closedCount,
      verifiedSettlementCount:
        sum.verifiedSettlementCount + row.verifiedSettlementCount,
      activeCount:
        sum.activeCount +
        (row.shiftCount - row.closedCount - row.incompleteCount),
      incompleteCount: sum.incompleteCount + row.incompleteCount,
      finalObligation: sum.finalObligation + row.finalObligation,
      closingCash: sum.closingCash + row.closingCash,
      actualSettlement: sum.actualSettlement + row.actualSettlement,
      cashDifference: sum.cashDifference + row.cashDifference,
    }),
    {
      closedCount: 0,
      verifiedSettlementCount: 0,
      activeCount: 0,
      incompleteCount: 0,
      finalObligation: 0,
      closingCash: 0,
      actualSettlement: 0,
      cashDifference: 0,
    },
  );

  const tabs = (keys: TableParamKeys) => (
    <div className="flex rounded-full border border-line bg-white p-0.5">
      {VIEW_TABS.map((tab) => {
        const active = view === tab.value;
        return (
          <Link
            key={tab.value}
            href={tableHref(PATHNAME, params, {
              lihat: tab.value === "shift" ? null : tab.value,
              [keys.page]: null,
              [keys.sort]: null,
              [keys.dir]: null,
              [keys.q]: null,
            })}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className={cn(
              "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
              active ? "bg-espresso text-white" : "text-muted-foreground hover:text-ink",
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </div>
  );

  let table: React.ReactNode;
  if (view === "shift") {
    const state = parseTableParams(params, {
      sortKeys: REPORT_CASH_SORT_KEYS,
      defaultSort: { key: "openedAt", dir: "desc" },
    });
    const { rows, total } = await getCashReport(context.filters, state);
    table = (
      <DataTable
        title="Kas per shift"
        description={`${total} shift · kas seharusnya = modal + penjualan tunai − pengeluaran`}
        actions={tabs(state.keys)}
        columns={shiftColumns}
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
          icon: <Coins className="size-5" />,
          title: "Tidak ada shift",
          description: "Belum ada shift pada periode dan filter ini.",
        }}
      />
    );
  } else {
    const state = parseTableParams(params, {
      sortKeys: SUMMARY_SORT_KEYS,
      defaultSort: view === "hari" ? { key: "label", dir: "desc" } : { key: "expectedCash", dir: "desc" },
    });
    const summary =
      view === "cabang"
        ? branchSummary
        : await getCashSummaryReport(context.filters, "hari");
    const { rows, total } = paginateInMemory(summary, state, {
      sortValues: {
        label: (r) => r.label,
        closedCount: (r) => r.closedCount,
        cashSales: (r) => r.cashSales,
        expectedCash: (r) => r.expectedCash,
        closingCash: (r) => r.closingCash,
        cashDifference: (r) => r.cashDifference,
      },
      searchText: view === "cabang" ? (r) => r.label : undefined,
    });
    table = (
      <DataTable
        title={view === "hari" ? "Kas per hari" : "Kas per cabang"}
        description="Hanya shift yang sudah ditutup."
        actions={tabs(state.keys)}
        columns={summaryColumns(view)}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(row) => row.key}
        search={view === "cabang" ? { placeholder: "Cari nama cabang" } : undefined}
        showPageSize
        empty={{
          icon: <Coins className="size-5" />,
          title: "Tidak ada shift",
          description: "Belum ada shift pada periode dan filter ini.",
        }}
      />
    );
  }

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Kas & setoran"
      description="Rekonsiliasi kas per shift berdasarkan tanggal buka shift. Kas seharusnya memakai rumus yang sama seperti saat tutup shift (pengeluaran yang tidak ditolak). Selisih final dihitung terhadap kewajiban setor: modal + tunai − pengeluaran yang disetujui."
      context={context}
      exportType="kas"
      extraParams={{ lihat: view === "shift" ? undefined : view }}
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Kewajiban setor"
          value={formatRupiah(totals.finalObligation)}
          icon={<Calculator className="size-4" />}
          hint={`${totals.closedCount} shift ditutup`}
        />
        <StatCard
          label="Kas dihitung staff"
          value={formatRupiah(totals.closingCash)}
          icon={<Banknote className="size-4" />}
          accent="leaf"
          hint={`Selisih hitung ${formatRupiah(totals.cashDifference)}`}
        />
        <StatCard
          label="Setoran aktual"
          value={formatRupiah(totals.actualSettlement)}
          icon={<Scale className="size-4" />}
          accent={
            totals.verifiedSettlementCount === totals.closedCount
              ? "leaf"
              : "sun"
          }
          hint={`${totals.verifiedSettlementCount}/${totals.closedCount} shift terverifikasi`}
        />
        <StatCard
          label="Shift aktif"
          value={`${totals.activeCount}`}
          icon={<Coins className="size-4" />}
          accent="neutral"
          hint={
            totals.incompleteCount > 0
              ? `Belum dihitung, begitu juga ${totals.incompleteCount} shift yang uangnya belum diisi`
              : "Belum masuk hitungan kas"
          }
        />
      </div>

      {table}
    </ReportDetailPage>
  );
}
