import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownToLine,
  ChevronRight,
  QrCode,
  Scale,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatDateTime, formatRupiah } from "@/lib/format";
import { reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import {
  getPaymentMethodBreakdown,
  getQrisReconciliationSummary,
  listReportTransactions,
  REPORT_TRANSACTION_SORT_KEYS,
} from "@/queries";
import {
  getDailyReport,
  getReportContext,
  parseTransactionListFilter,
  QRIS_STATUS_LABELS,
  type QrisStatusParam,
} from "@/services/reports";

export const metadata: Metadata = {
  title: "Pembayaran · Laporan",
};

const PATHNAME = "/admin/laporan/pembayaran";
const DAY_SORT_KEYS = ["date", "cash", "qris", "total"] as const;

type DayRow = Awaited<ReturnType<typeof getDailyReport>>[number];
type QrisRow = Awaited<ReturnType<typeof listReportTransactions>>["rows"][number];

function percent(part: number, whole: number) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

const QRIS_STATUS_TONE = {
  PENDING: "warning",
  VERIFIED: "success",
  DISPUTED: "danger",
} as const;

const dayColumns: DataTableColumn<DayRow>[] = [
  {
    id: "date",
    header: "Tanggal",
    sortKey: "date",
    sortFirst: "desc",
    cell: (day) => (
      <span className="font-semibold">
        {formatDate(`${day.date}T12:00:00+07:00`, {
          weekday: "short",
          day: "numeric",
          month: "short",
          year: "numeric",
        })}
      </span>
    ),
  },
  {
    id: "cash",
    header: "Tunai",
    sortKey: "cash",
    sortFirst: "desc",
    align: "right",
    cell: (day) => formatRupiah(day.cash),
  },
  {
    id: "qris",
    header: "QRIS",
    sortKey: "qris",
    sortFirst: "desc",
    align: "right",
    cell: (day) => formatRupiah(day.qris),
  },
  {
    id: "split",
    header: "Porsi QRIS",
    align: "right",
    hideBelow: "md",
    cell: (day) =>
      day.total > 0 ? (
        <span className="inline-flex items-center gap-2">
          <span className="flex h-1.5 w-16 overflow-hidden rounded-full bg-[#f4e9dd]">
            <span
              className="h-full bg-[#9dc9b7]"
              style={{ width: `${percent(day.qris, day.total)}%` }}
            />
          </span>
          {percent(day.qris, day.total)}%
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "total",
    header: "Total",
    sortKey: "total",
    sortFirst: "desc",
    align: "right",
    cell: (day) => (
      <>
        <span className="font-bold">{formatRupiah(day.total)}</span>
        <span className="block text-xs text-muted-foreground">{day.count} trx</span>
      </>
    ),
  },
];

const qrisColumns: DataTableColumn<QrisRow>[] = [
  {
    id: "invoiceNumber",
    header: "Invoice & Referensi",
    sortKey: "invoiceNumber",
    cell: (trx) => (
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-1.5 font-semibold">
          <span className="truncate">{trx.invoiceNumber}</span>
          {trx.qrisReference ? (
            <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
              Ref {trx.qrisReference}
            </Badge>
          ) : (
            <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
              <TriangleAlert className="size-3" />
              Tanpa ref
            </Badge>
          )}
        </p>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          <span className="sm:hidden">{formatDateTime(trx.createdAt)} · </span>
          {trx.staffName} · {trx.branchName}
        </p>
        {trx.qrisStatus === "DISPUTED" && trx.qrisReviewNote ? (
          <p className="mt-0.5 text-xs text-berry">
            Bermasalah: {trx.qrisReviewNote}
          </p>
        ) : null}
      </div>
    ),
  },
  {
    id: "createdAt",
    header: "Waktu",
    sortKey: "createdAt",
    sortFirst: "desc",
    hideBelow: "sm",
    cell: (trx) => formatDateTime(trx.createdAt),
  },
  {
    id: "qrisStatus",
    header: "Rekonsiliasi",
    align: "center",
    cell: (trx) =>
      trx.qrisStatus ? (
        <Badge
          tone={QRIS_STATUS_TONE[trx.qrisStatus]}
          className="px-1.5 py-0.5 text-xs"
        >
          {QRIS_STATUS_LABELS[trx.qrisStatus]}
        </Badge>
      ) : (
        <span className="text-muted-foreground">—</span>
      ),
  },
  {
    id: "total",
    header: "Nominal",
    sortKey: "total",
    sortFirst: "desc",
    align: "right",
    cell: (trx) => (
      <span
        className={cn(
          "font-bold",
          trx.qrisStatus === "DISPUTED" && "text-berry",
        )}
      >
        {formatRupiah(trx.amount)}
        {trx.amount !== trx.total ? (
          <span className="block text-xs font-normal text-muted-foreground">
            campur, total {formatRupiah(trx.total)}
          </span>
        ) : null}
      </span>
    ),
  },
];

const QRIS_TABS: { label: string; value: QrisStatusParam | null }[] = [
  { label: "Semua QRIS", value: null },
  { label: "Menunggu", value: "menunggu" },
  { label: "Terverifikasi", value: "terverifikasi" },
  { label: "Bermasalah", value: "bermasalah" },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const qrisFilter = parseTransactionListFilter({
    method: "QRIS",
    qris: firstValue(params.qris),
    tanpaRef: firstValue(params.tanpaRef),
  });

  const dayState = parseTableParams(params, {
    sortKeys: DAY_SORT_KEYS,
    defaultSort: { key: "date", dir: "desc" },
  });
  const qrisState = parseTableParams(params, {
    prefix: "qr",
    sortKeys: REPORT_TRANSACTION_SORT_KEYS,
    defaultSort: { key: "createdAt", dir: "desc" },
  });

  const [days, qrisSummary, qrisList, methodBreakdown] = await Promise.all([
    getDailyReport(context.filters),
    getQrisReconciliationSummary(context.filters),
    listReportTransactions(
      {
        ...context.filters,
        paymentMethod: "QRIS",
        qrisStatus: qrisFilter.qrisStatus,
        missingRefOnly: qrisFilter.missingRefOnly,
      },
      qrisState,
    ),
    getPaymentMethodBreakdown(context.filters),
  ]);

  const { rows: dayRows, total: dayTotal } = paginateInMemory(days, dayState, {
    sortValues: {
      date: (d) => d.date,
      cash: (d) => d.cash,
      qris: (d) => d.qris,
      total: (d) => d.total,
    },
  });

  const cash = days.reduce((sum, d) => sum + d.cash, 0);
  const qris = days.reduce((sum, d) => sum + d.qris, 0);
  const all = cash + qris;
  const qrisPercent = percent(qris, all);
  const cashPercent = all > 0 ? 100 - qrisPercent : 0;
  const filterQuery = reportQuery(context.filters);
  const transactionsHref = (method: "CASH" | "QRIS") =>
    `/admin/laporan/transaksi?${filterQuery}&method=${method}`;

  const qrisExportParams = new URLSearchParams(filterQuery);
  qrisExportParams.set("type", "qris");
  if (qrisFilter.qrisParam) qrisExportParams.set("qris", qrisFilter.qrisParam);
  if (qrisFilter.missingRefParam) {
    qrisExportParams.set("tanpaRef", qrisFilter.missingRefParam);
  }

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Pembayaran"
      description="Perbandingan penerimaan tunai dan QRIS, rekonsiliasi nomor referensi QRIS dengan mutasi rekening, serta rincian per hari."
      context={context}
      exportType="pembayaran"
      extraParams={{
        qris: qrisFilter.qrisParam,
        tanpaRef: qrisFilter.missingRefParam,
      }}
    >
      <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-4">
        <Link href={transactionsHref("CASH")} className="group block">
          <StatCard
            label="Tunai"
            value={formatRupiah(cash)}
            icon={<Wallet className="size-4" />}
            hint={
              <span className="flex items-center gap-1">
                {cashPercent}% dari omzet · lihat transaksi
                <ChevronRight className="size-3 transition group-hover:translate-x-0.5" />
              </span>
            }
            className="h-full transition group-hover:border-brand/40"
          />
        </Link>
        <Link href={transactionsHref("QRIS")} className="group block">
          <StatCard
            label="QRIS"
            value={formatRupiah(qris)}
            icon={<QrCode className="size-4" />}
            accent="leaf"
            hint={
              <span className="flex items-center gap-1">
                {qrisPercent}% dari omzet · {qrisSummary.totalCount} trx
                <ChevronRight className="size-3 transition group-hover:translate-x-0.5" />
              </span>
            }
            className="h-full transition group-hover:border-brand/40"
          />
        </Link>
        <StatCard
          label="Total diterima"
          value={formatRupiah(all)}
          icon={<Scale className="size-4" />}
          accent="sun"
          hint={`${days.reduce((sum, d) => sum + d.count, 0)} transaksi`}
        />
      </div>

      <section className="card p-4 sm:p-5">
        <div className="flex h-3 overflow-hidden rounded-full bg-[#f4e9dd]">
          <div
            className="h-full bg-gradient-to-r from-brand to-[#ff9d6d]"
            style={{ width: `${cashPercent}%` }}
          />
          <div className="h-full bg-[#9dc9b7]" style={{ width: `${qrisPercent}%` }} />
        </div>
        <div className="mt-2.5 flex justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-brand" />
            Tunai {cashPercent}%
          </span>
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-[#9dc9b7]" />
            QRIS {qrisPercent}%
          </span>
        </div>
      </section>

      {methodBreakdown.length > 0 ? (
        <section className="card overflow-hidden">
          <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
            <h2 className="font-display text-base font-bold text-ink">
              Rincian per metode pembayaran
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Berdasarkan master metode pembayaran, termasuk estimasi biaya admin (MDR). Bayar campur dibagi ke dua metodenya.
            </p>
          </div>
          <div className="divide-y divide-line/70">
            {methodBreakdown.map((item) => {
              const netAmount = Math.max(0, item.grossAmount - item.feeAmount);
              return (
                <div
                  key={item.key}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink">{item.name}</span>
                    <Badge tone={item.kind === "CASH" ? "success" : "brand"}>
                      {item.kind === "CASH" ? "Tunai" : "Non-tunai"}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {[
                        item.transactionCount > 0 || item.splitCount === 0
                          ? `${item.transactionCount} trx`
                          : null,
                        item.splitCount > 0
                          ? `bagian tunai ${item.splitCount} trx campur`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" + ")}
                    </span>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-ink">
                      {formatRupiah(item.grossAmount)}
                    </p>
                    {item.feeAmount > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        MDR {formatRupiah(item.feeAmount)} · bersih{" "}
                        <span className="font-semibold text-ink">
                          {formatRupiah(netAmount)}
                        </span>
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      <section className="card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Rekonsiliasi QRIS
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Cocokkan nomor referensi QRIS dengan mutasi rekening merchant.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {qrisSummary.pendingCount > 0 ? (
              <Link
                href="/admin/persetujuan/qris"
                className={buttonClass({ size: "sm" })}
              >
                Proses {qrisSummary.pendingCount} QRIS
              </Link>
            ) : null}
            <Link
              href={`/api/admin/reports/export?${qrisExportParams}`}
              className={buttonClass({ variant: "secondary", size: "sm" })}
              prefetch={false}
            >
              <ArrowDownToLine className="size-3.5" />
              Ekspor mutasi QRIS
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-line/80 bg-[#fffaf3] p-3">
            <p className="text-xs text-muted-foreground">Terverifikasi</p>
            <p className="mt-0.5 font-display text-base font-bold text-leaf">
              {formatRupiah(qrisSummary.verifiedAmount)}
            </p>
            <p className="text-xs text-muted-foreground">
              {qrisSummary.verifiedCount} transaksi
            </p>
          </div>
          <div className="rounded-xl border border-line/80 bg-[#fffaf3] p-3">
            <p className="text-xs text-muted-foreground">Menunggu cek</p>
            <p className="mt-0.5 font-display text-base font-bold text-[#8a6107]">
              {formatRupiah(qrisSummary.pendingAmount)}
            </p>
            <p className="text-xs text-muted-foreground">
              {qrisSummary.pendingCount} transaksi
            </p>
          </div>
          <div className="rounded-xl border border-line/80 bg-[#fffaf3] p-3">
            <p className="text-xs text-muted-foreground">Bermasalah</p>
            <p
              className={cn(
                "mt-0.5 font-display text-base font-bold",
                qrisSummary.disputedCount > 0 ? "text-berry" : "text-ink",
              )}
            >
              {formatRupiah(qrisSummary.disputedAmount)}
            </p>
            <p className="text-xs text-muted-foreground">
              {qrisSummary.disputedCount} transaksi
            </p>
          </div>
          <div className="rounded-xl border border-line/80 bg-[#fffaf3] p-3">
            <p className="text-xs text-muted-foreground">Tanpa referensi</p>
            <p
              className={cn(
                "mt-0.5 font-display text-base font-bold",
                qrisSummary.missingRefCount > 0 ? "text-[#8a6107]" : "text-ink",
              )}
            >
              {qrisSummary.missingRefCount} trx
            </p>
            <p className="text-xs text-muted-foreground">
              {formatRupiah(qrisSummary.missingRefAmount)}
            </p>
          </div>
        </div>
      </section>

      <DataTable
        title="Daftar transaksi QRIS"
        description={`${qrisList.total} transaksi QRIS · total ${formatRupiah(qrisList.totalAmount)}`}
        actions={
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="flex rounded-full border border-line bg-white p-0.5">
              {QRIS_TABS.map((tab) => {
                const active = (qrisFilter.qrisParam ?? null) === tab.value;
                return (
                  <Link
                    key={tab.label}
                    href={tableHref(PATHNAME, params, {
                      qris: tab.value,
                      [qrisState.keys.page]: null,
                    })}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-full px-3 py-1.5 text-xs font-semibold transition",
                      active
                        ? "bg-espresso text-white"
                        : "text-muted-foreground hover:text-ink",
                    )}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
            <Link
              href={tableHref(PATHNAME, params, {
                tanpaRef: qrisFilter.missingRefOnly ? null : "1",
                [qrisState.keys.page]: null,
              })}
              scroll={false}
              aria-current={qrisFilter.missingRefOnly ? "true" : undefined}
              className={cn(
                "inline-flex min-h-9 items-center rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                qrisFilter.missingRefOnly
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:text-ink",
              )}
            >
              Tanpa referensi
            </Link>
          </div>
        }
        columns={qrisColumns}
        rows={qrisList.rows}
        total={qrisList.total}
        state={qrisState}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(trx) => trx.id}
        getRowHref={(trx) => `/admin/laporan/transaksi/${trx.id}`}
        search={{ placeholder: "Cari invoice, referensi RRN, staff, atau cabang" }}
        showPageSize
        empty={{
          icon: <QrCode className="size-5" />,
          title: "Belum ada transaksi QRIS",
          description: "Tidak ada transaksi QRIS pada periode dan filter ini.",
        }}
      />

      <DataTable
        title="Rincian per hari"
        columns={dayColumns}
        rows={dayRows}
        total={dayTotal}
        state={dayState}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(day) => day.date}
        showPageSize
      />
    </ReportDetailPage>
  );
}
