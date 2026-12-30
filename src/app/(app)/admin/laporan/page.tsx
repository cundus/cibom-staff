import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowUpRight,
  Banknote,
  CalendarRange,
  ChartNoAxesColumnIncreasing,
  ChevronRight,
  CircleAlert,
  Cookie,
  ReceiptText,
  Scale,
  Store,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { DailySalesChart } from "@/components/daily-sales-chart";
import {
  ReportExportLink,
  ReportFilterBar,
  ReportMobileNav,
} from "@/components/report-page";
import { paymentLabel } from "@/components/payment-kind-badge";
import { Avatar } from "@/components/ui/avatar";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PeriodChange } from "@/components/ui/period-change";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import { fillDailySeries } from "@/lib/daily-series";
import { getReportData } from "@/services/reports";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatTime,
} from "@/lib/format";
import { cn } from "@/lib/format";
import { parseReportFilters, reportQuery } from "@/lib/report-filters";

/** Jumlah shift yang tampil di ringkasan; sisanya di halaman detail. */

export const metadata: Metadata = {
  title: "Laporan penjualan",
};

const PATHNAME = "/admin/laporan";

/** Tautan dari kartu ringkas ke halaman detail laporan, membawa filter aktif. */
function DetailLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-brand hover:underline"
    >
      {children}
      <ChevronRight className="size-3.5" />
    </Link>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{
    from?: string;
    to?: string;
    branchId?: string;
    staffId?: string;
    businessUnitId?: string;
  }>;
}) {
  await requirePermission("reports:view");
  const query = await searchParams;
  const { filters, today, rangeWarning } = parseReportFilters(query);
  const { fromKey, toKey } = filters;
  const data = await getReportData(filters);
  const chart = fillDailySeries(fromKey, toKey, data.series);
  const maxProduct = Math.max(
    ...data.topProducts.map((product) => product.quantity),
    1,
  );
  const maxBranch = Math.max(
    ...data.branchRows.map((branch) => branch.totalSales),
    1,
  );
  const qrisPercent =
    data.metrics.totalSales > 0
      ? Math.round(
          (data.metrics.totalQrisSales / data.metrics.totalSales) * 100,
        )
      : 0;
  const cashPercent = data.metrics.totalSales > 0 ? 100 - qrisPercent : 0;
  const averagePerTransaction =
    data.metrics.totalTransactions > 0
      ? Math.round(data.metrics.totalSales / data.metrics.totalTransactions)
      : 0;
  const filterQuery = reportQuery(filters);
  const recentShifts = data.shifts;
  const selectedBranch = data.branchOptions.find(
    (branch) => branch.id === filters.branchId,
  );
  const selectedStaff = data.staffOptions.find(
    (staff) => staff.id === filters.staffId,
  );
  const selectedUnit = data.businessUnitOptions.find(
    (unit) => unit.id === filters.businessUnitId,
  );
  const context = {
    filters,
    today,
    rangeWarning,
    branchOptions: data.branchOptions,
    staffOptions: data.staffOptions,
    businessUnitOptions: data.businessUnitOptions,
  };
  const detail = (slug: string) => `${PATHNAME}/${slug}?${filterQuery}`;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <ReportMobileNav pathname={PATHNAME} query={filterQuery} />
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <ChartNoAxesColumnIncreasing className="size-3.5" />
            Panel admin · CIBOM
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Laporan penjualan
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Ikhtisar omzet, transaksi, dan kesehatan kas semua cabang. Buka
            tiap bagian untuk rincian lengkapnya.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ReportExportLink type="keuangan" context={context} />
          <span className="hidden items-center gap-1.5 rounded-full border border-line bg-white px-3 py-2 text-xs font-semibold text-muted-foreground sm:flex">
            <span className="size-1.5 rounded-full bg-leaf" />
            Data real-time
          </span>
        </div>
      </div>

      <ReportFilterBar pathname={PATHNAME} context={context} />

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        <StatCard
          label="Total omzet"
          value={formatRupiah(data.metrics.totalSales)}
          icon={<Banknote className="size-4" />}
          change={
            <PeriodChange
              current={data.metrics.totalSales}
              previous={data.previous.totalSales}
              previousRange={data.previous.range}
            />
          }
          hint={
            selectedBranch || selectedStaff || selectedUnit
              ? "Sesuai filter aktif"
              : "Semua cabang"
          }
        />
        <StatCard
          label="Total pengeluaran"
          value={formatRupiah(data.metrics.totalExpenses)}
          icon={<Wallet className="size-4" />}
          accent="sun"
          change={
            <PeriodChange
              current={data.metrics.totalExpenses}
              previous={data.previous.totalExpenses}
              previousRange={data.previous.range}
              invert
            />
          }
          hint={`${data.expenseCount} pengeluaran dalam periode terpilih`}
        />
        <StatCard
          label="Omzet setelah pengeluaran"
          value={formatRupiah(data.metrics.netSales)}
          icon={<Banknote className="size-4" />}
          accent={data.metrics.netSales >= 0 ? "leaf" : "sun"}
          change={
            <PeriodChange
              current={data.metrics.netSales}
              previous={data.previous.netSales}
              previousRange={data.previous.range}
            />
          }
          hint="Belum dikurangi modal barang, jadi bukan laba"
        />
        <StatCard
          label="Transaksi"
          value={`${data.metrics.totalTransactions}`}
          icon={<ReceiptText className="size-4" />}
          accent="sun"
          change={
            <PeriodChange
              current={data.metrics.totalTransactions}
              previous={data.previous.totalTransactions}
              previousRange={data.previous.range}
            />
          }
          hint={`${data.metrics.totalItemsSold} item terjual`}
        />
        <StatCard
          label="Rata-rata / trx"
          value={formatRupiah(averagePerTransaction)}
          icon={<TrendingUp className="size-4" />}
          accent="leaf"
          hint="Nilai belanja pelanggan"
        />
        <StatCard
          label="Selisih kas"
          value={formatRupiah(data.cashVariance)}
          icon={<Scale className="size-4" />}
          accent={data.cashVariance === 0 ? "leaf" : "sun"}
          hint={`${data.closedShiftCount} shift ditutup · per tanggal buka shift`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] xl:gap-5">
        <div className="min-w-0 space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-bold tracking-[-0.01em] text-ink">
                  Tren omzet
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {chart.length} hari dalam periode terpilih
                </p>
              </div>
              <div className="text-right">
                <p className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink sm:text-2xl">
                  {formatRupiah(data.metrics.totalSales)}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {data.metrics.totalTransactions} transaksi
                </p>
                <div className="mt-1">
                  <DetailLink href={detail("omzet")}>Rincian harian</DetailLink>
                </div>
              </div>
            </div>

            <div className="mt-5">
              <DailySalesChart days={chart} />
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Performa cabang
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Omzet dan pengeluaran per gerobak
                </p>
              </div>
              <DetailLink href={detail("cabang")}>Lihat semua</DetailLink>
            </div>
            {data.branchRows.length > 0 ? (
              <div className="space-y-4 p-4 sm:p-5">
                {data.branchRows.map((branch, index) => (
                  <div key={branch.branchId}>
                    <div className="flex items-center gap-2">
                      <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-xs font-bold text-[#846d59]">
                        {index + 1}
                      </span>
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">
                        {branch.branchName}
                      </p>
                      <span className="text-xs text-muted-foreground">
                        {branch.transactionCount} trx
                      </span>
                      <span className="shrink-0 text-sm font-bold text-ink">
                        {formatRupiah(branch.totalSales)}
                      </span>
                    </div>
                    <div className="mt-1 ml-7 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span>Pengeluaran {formatRupiah(branch.totalExpenses)}</span>
                      <span className="font-semibold text-ink">Setelah pengeluaran {formatRupiah(branch.netSales)}</span>
                    </div>
                    <div className="mt-1.5 ml-7 h-1.5 overflow-hidden rounded-full bg-[#f4e9dd]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#d98a54] to-sun"
                        style={{
                          width: `${Math.max(
                            branch.totalSales > 0 ? 4 : 0,
                            (branch.totalSales / maxBranch) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<Store className="size-5" />}
                  title="Belum ada data cabang"
                  description="Data akan muncul setelah ada penjualan atau pengeluaran pada periode ini."
                  className="py-8"
                />
              </div>
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">Riwayat shift</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">Total sepanjang shift, berdasarkan tanggal buka shift.</p>
              </div>
              <DetailLink href={detail("shift")}>
                Lihat semua {data.shiftCount}
              </DetailLink>
            </div>
            {data.shifts.length > 0 ? (
              <div>
                <div className="hidden grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_0.7fr] gap-3 border-b border-line/70 bg-[#fffaf3] px-5 py-2 text-xs font-bold tracking-wide text-muted-foreground uppercase sm:grid">
                  <span>Waktu</span>
                  <span>Staff</span>
                  <span>Cabang</span>
                  <span className="text-right">Omzet</span>
                  <span className="text-right">Kas</span>
                </div>
                <div className="divide-y divide-line/70">
                  {recentShifts.map((shift) => (
                    <Link
                      key={shift.id}
                      href={`/shifts/${shift.id}`}
                      className="group block px-4 py-3 transition hover:bg-[#fffaf3] sm:grid sm:grid-cols-[1.1fr_0.9fr_0.9fr_0.7fr_0.7fr] sm:items-center sm:gap-3 sm:px-5"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="flex size-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[#f8f1e8] sm:hidden">
                          <span className="font-display text-sm leading-none font-bold text-ink">
                            {new Date(shift.openedAt).getDate()}
                          </span>
                          <span className="mt-0.5 text-xs leading-none text-muted-foreground uppercase">
                            {new Intl.DateTimeFormat("id-ID", {
                              month: "short",
                              timeZone: "Asia/Jakarta",
                            }).format(new Date(shift.openedAt))}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                            {formatDate(shift.openedAt, {
                              day: "numeric",
                              month: "short",
                            })}
                            <Badge
                              tone={
                                shift.status === "OPEN" ? "warning" : "success"
                              }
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
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {formatTime(shift.openedAt)}
                            {shift.closedAt
                              ? `–${formatTime(shift.closedAt)}`
                              : " · berjalan"}
                            <span className="sm:hidden">
                              {" "}
                              · {shift.staffName}
                            </span>
                          </p>
                        </div>
                      </div>
                      <div className="hidden items-center gap-1.5 sm:flex">
                        <Avatar name={shift.staffName} size="sm" />
                        <span className="truncate text-sm font-medium text-ink">
                          {shift.staffName}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm text-muted-foreground sm:mt-0 sm:text-ink">
                        {shift.branchName}
                      </p>
                      <div className="mt-1 flex items-center justify-between sm:mt-0 sm:block sm:text-right">
                        <span className="text-xs text-muted-foreground sm:hidden">
                          Omzet
                        </span>
                        <span className="text-sm font-bold text-ink">
                          {formatRupiah(shift.totalSales)}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {shift.totalTransactions} trx
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          Pengeluaran {formatRupiah(shift.totalExpenses)}
                        </span>
                        <span className="block text-xs font-semibold text-ink">
                          Setelah pengeluaran {formatRupiah(shift.netSales)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between sm:mt-0 sm:block sm:text-right">
                        <span className="text-xs text-muted-foreground sm:hidden">
                          Selisih kas
                        </span>
                        <span
                          className={cn(
                            "text-sm font-semibold",
                            shift.cashDifference === null
                              ? "text-muted-foreground"
                              : shift.cashDifference === 0
                                ? "text-leaf"
                                : "text-[#a0710a]",
                          )}
                        >
                          {shift.cashDifference !== null
                            ? formatRupiah(shift.cashDifference)
                            : shift.status === "CLOSED"
                              ? "Belum diisi"
                              : "—"}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-4">
                <EmptyState
                  icon={<CalendarRange className="size-5" />}
                  title="Tidak ada shift"
                  description="Belum ada shift pada periode dan filter ini."
                  className="py-8"
                />
              </div>
            )}
          </section>
        </div>

        <div className="min-w-0 space-y-4 xl:space-y-5">
          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-ink">
                Ringkasan pembayaran
              </h2>
              <DetailLink href={detail("pembayaran")}>Rincian</DetailLink>
            </div>
            <div className="mt-4 flex h-2.5 overflow-hidden rounded-full bg-[#f4e9dd]">
              <div
                className="h-full bg-gradient-to-r from-brand to-[#ff9d6d]"
                style={{ width: `${cashPercent}%` }}
              />
              <div
                className="h-full bg-[#9dc9b7]"
                style={{ width: `${qrisPercent}%` }}
              />
            </div>
            <div className="mt-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-2 rounded-full bg-brand" />
                  Tunai
                </span>
                <span className="text-sm font-bold text-ink">
                  {formatRupiah(data.metrics.totalCashSales)}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({cashPercent}%)
                  </span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span className="size-2 rounded-full bg-[#9dc9b7]" />
                  QRIS
                </span>
                <span className="text-sm font-bold text-ink">
                  {formatRupiah(data.metrics.totalQrisSales)}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    ({qrisPercent}%)
                  </span>
                </span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 border-t border-dashed border-line pt-3">
              <div className="rounded-xl bg-[#fffaf3] px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Shift aktif</p>
                <p className="mt-0.5 text-sm font-bold text-ink">
                  {data.activeShiftCount}
                </p>
              </div>
              <div className="rounded-xl bg-[#fffaf3] px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Shift ditutup</p>
                <p className="mt-0.5 text-sm font-bold text-ink">
                  {data.closedShiftCount}
                </p>
              </div>
            </div>

            <div
              className={cn(
                "mt-2 flex items-center gap-2 rounded-xl px-3 py-2.5",
                data.cashVariance === 0
                  ? "bg-leaf-soft text-leaf"
                  : "bg-sun-soft text-[#81631b]",
              )}
            >
              {data.cashVariance === 0 ? (
                <Wallet className="size-3.5 shrink-0" />
              ) : (
                <CircleAlert className="size-3.5 shrink-0" />
              )}
              <p className="text-xs leading-relaxed">
                {data.cashVariance === 0
                  ? "Kas semua shift yang ditutup sudah sesuai."
                  : `Ada akumulasi selisih kas ${formatRupiah(data.cashVariance)} dari shift yang ditutup.`}
              </p>
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">Rincian pengeluaran</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Berdasarkan waktu pencatatan. {data.expenseCount} pengeluaran sesuai filter.
                </p>
              </div>
              <DetailLink href={detail("pengeluaran")}>Lihat semua</DetailLink>
            </div>
            {data.expenses.length > 0 ? (
              <>
                <div className="divide-y divide-line/70">
                  {data.expenses.map((expense) => (
                    <Link key={expense.id} href={`/shifts/${expense.shiftId}`}
                      className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-[#fffaf3] sm:px-5">
                      <div className="min-w-0">
                        <p className="break-words text-xs font-semibold text-ink">
                          {expense.description}
                          {expense.status === "CANCELLED" ? (
                            <ReversalBadge
                              kind="cancelled"
                              className="ml-1.5 px-1.5 py-0.5 align-middle text-xs"
                            />
                          ) : expense.status !== "APPROVED" ? (
                            <Badge
                              tone={
                                expense.status === "PENDING"
                                  ? "warning"
                                  : "danger"
                              }
                              className="ml-1.5 px-1.5 py-0.5 align-middle text-xs"
                            >
                              {expense.status === "PENDING"
                                ? "Menunggu"
                                : "Ditolak"}
                            </Badge>
                          ) : null}
                        </p>
                        <p className="mt-1 break-words text-xs text-muted-foreground">{expense.branchName} · {expense.staffName}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{formatDateTime(expense.createdAt)}</p>
                      </div>
                      <span className={`shrink-0 text-sm font-bold ${expense.status === "REJECTED" || expense.status === "CANCELLED" ? "text-muted-foreground line-through" : "text-berry"}`}>{formatRupiah(expense.amount)}</span>
                    </Link>
                  ))}
                </div>
                {data.expenseCount > data.expenses.length ? (
                  <p className="px-4 py-3 text-xs text-muted-foreground sm:px-5">Menampilkan {data.expenses.length} terbaru dari {data.expenseCount}.</p>
                ) : null}
              </>
            ) : <p className="p-4 text-xs text-muted-foreground sm:p-5">Belum ada pengeluaran pada periode dan filter ini.</p>}
          </section>

          <section className="card p-4 sm:p-5">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Produk teratas
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Berdasarkan jumlah terjual
                </p>
              </div>
              <DetailLink href={detail("produk")}>Lihat semua</DetailLink>
            </div>
            {data.topProducts.length > 0 ? (
              <div className="mt-4 space-y-3">
                {data.topProducts.map((product, index) => (
                  <div key={product.productKey} className="flex gap-2">
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-xs font-bold text-[#846d59]">
                      {index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 truncate text-sm font-semibold text-ink">
                          {product.productName}
                        </p>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {product.quantity} pcs
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#f4e9dd]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
                            style={{
                              width: `${Math.max(
                                6,
                                (product.quantity / maxProduct) * 100,
                              )}%`,
                            }}
                          />
                        </div>
                        <span className="w-20 shrink-0 text-right text-xs font-semibold text-ink">
                          {formatRupiah(product.revenue)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<Cookie className="size-5" />}
                title="Belum ada penjualan"
                description="Data produk akan muncul setelah ada transaksi."
                className="mt-4 py-8"
              />
            )}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5">
              <h2 className="font-display text-base font-bold text-ink">
                Transaksi terbaru
              </h2>
              <DetailLink href={detail("transaksi")}>Lihat semua</DetailLink>
            </div>
            {data.recentTransactions.length > 0 ? (
              <div className="divide-y divide-line/70">
                {data.recentTransactions.slice(0, 6).map((transaction) => (
                  <div
                    key={transaction.id}
                    className="flex items-center gap-2 px-4 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {transaction.invoiceNumber}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-muted-foreground">
                        {transaction.staffName} · {transaction.branchName}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-sm font-bold text-ink">
                        {formatRupiah(transaction.total)}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {paymentLabel(transaction)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-4 py-6 text-center text-xs text-muted-foreground">
                Belum ada transaksi.
              </div>
            )}
          </section>

        </div>
      </div>

      <div className="flex items-center justify-between border-t border-line/80 pt-3 text-xs text-muted-foreground">
        <span>
          Laporan untuk {selectedUnit?.name ?? "semua unit"} ·{" "}
          {selectedBranch?.name ?? "semua cabang"} ·{" "}
          {selectedStaff?.name ?? "semua staff"}
        </span>
        <Link
          href="/admin"
          className="flex items-center gap-1 font-semibold text-brand hover:text-brand-dark"
        >
          Kembali ke ringkasan
          <ArrowUpRight className="size-3" />
        </Link>
      </div>
    </div>
  );
}
