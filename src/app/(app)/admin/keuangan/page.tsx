import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronDown, ChevronRight, CircleAlert, Coins } from "lucide-react";
import {
  FinanceExportLink,
  FinanceFilterBar,
  FinanceShell,
} from "@/components/finance-page";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePermission } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import { formatNumber, formatRupiah } from "@/lib/format";
import { periodLabel } from "@/lib/period";
import { hasPermission, type Permission } from "@/lib/permissions";
import { parseReportFilters } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import {
  getProfitLossByBranch,
  getProfitLossNotes,
  getProfitLossSummary,
  KITCHEN_SUPPLY_LABEL,
  OUTLET_SUPPLY_LABEL,
  type FinanceFilters,
  type ProfitLossBranch,
  type ProfitLossSummary,
  type ProfitLossSupply,
} from "@/queries/finance";
import {
  getCachedAllBranchOptions,
  getCachedBusinessUnits,
} from "@/queries/master-cache";
import { getPaymentMethodBreakdown } from "@/queries/payment-methods";

export const metadata: Metadata = {
  title: "Laba rugi",
};

const PATHNAME = "/admin/keuangan";

const dayFormat = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "short",
  timeZone: "Asia/Jakarta",
});

function money(value: number) {
  return value < 0 ? `− ${formatRupiah(-value)}` : formatRupiah(value);
}

function profitClass(value: number) {
  return value < 0 ? "text-berry" : "text-leaf";
}

/** Tautan ke rincian; tanpa `branchId` menuju rincian semua cabang. */
function detailHref(filters: FinanceFilters, branchId?: string) {
  const params = new URLSearchParams({ from: filters.fromKey, to: filters.toKey });
  if (filters.businessUnitId) params.set("businessUnitId", filters.businessUnitId);
  if (branchId) params.set("branchId", branchId);
  else params.set("rincian", "semua");
  return `${PATHNAME}?${params}`;
}

function BranchTable({
  rows,
  filters,
}: {
  rows: ProfitLossBranch[];
  filters: FinanceFilters;
}) {
  const sum = (pick: (row: ProfitLossBranch) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const total: ProfitLossBranch = {
    branchId: null,
    branchName: "TOTAL",
    omzet: sum((row) => row.omzet),
    totalHpp: sum((row) => row.totalHpp),
    grossProfit: sum((row) => row.grossProfit),
    expenses: sum((row) => row.expenses),
    losses: sum((row) => row.losses),
    otherIncome: sum((row) => row.otherIncome),
    netProfit: sum((row) => row.netProfit),
    transactionCount: sum((row) => row.transactionCount),
  };
  const hasOtherIncome = rows.some((row) => row.otherIncome !== 0);
  const lines = [...rows, total];
  const hrefOf = (row: ProfitLossBranch) =>
    row === total
      ? detailHref(filters)
      : row.branchId
        ? detailHref(filters, row.branchId)
        : null;

  return (
    <section className="card overflow-hidden">
      <ul className="divide-y divide-line/70 lg:hidden">
        {lines.map((row) => {
          const href = hrefOf(row);
          const content = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-bold text-ink">
                  {row.branchName}
                </span>
                <span className="block text-sm text-muted-foreground">
                  {row.omzet > 0
                    ? `Jual ${formatRupiah(row.omzet)}`
                    : `Pengeluaran ${formatRupiah(row.expenses)}`}
                </span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-xs text-muted-foreground">
                  Laba bersih
                </span>
                <span
                  className={cn("font-bold tabular-nums", profitClass(row.netProfit))}
                >
                  {money(row.netProfit)}
                </span>
              </span>
              <ChevronRight
                className={cn(
                  "size-4 shrink-0 text-muted-foreground",
                  !href && "invisible",
                )}
              />
            </>
          );
          const className = cn(
            "flex min-h-14 items-center gap-3 px-4 py-3",
            row === total && "bg-canvas",
          );
          return (
            <li key={row.branchId ?? row.branchName}>
              {href ? (
                <Link href={href} className={className}>
                  {content}
                </Link>
              ) : (
                <div className={className}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="hidden overflow-x-auto lg:block [&_td]:py-3 [&_td:first-child]:pl-5 [&_td:last-child]:pr-5 [&_th:first-child]:pl-5 [&_th:last-child]:pr-5">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cabang</TableHead>
              <TableHead className="text-right">Penjualan</TableHead>
              <TableHead className="text-right">Modal barang</TableHead>
              <TableHead className="text-right">Untung jualan</TableHead>
              <TableHead className="text-right">Pengeluaran</TableHead>
              <TableHead className="text-right">Hilang & rusak</TableHead>
              {hasOtherIncome ? (
                <TableHead className="text-right">Pemasukan lain</TableHead>
              ) : null}
              <TableHead className="text-right">Laba bersih</TableHead>
              <TableHead className="text-right">Transaksi</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((row) => {
              const href = hrefOf(row);
              return (
                <TableRow
                  key={row.branchId ?? row.branchName}
                  className={cn(
                    "relative tabular-nums",
                    row === total && "bg-canvas font-bold",
                  )}
                >
                  <TableCell className="font-bold whitespace-nowrap text-ink">
                    {href ? (
                      <Link
                        href={href}
                        className="after:absolute after:inset-0 hover:underline"
                      >
                        {row.branchName}
                      </Link>
                    ) : (
                      row.branchName
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap">{money(row.omzet)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap text-muted-foreground">{money(row.totalHpp)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">{money(row.grossProfit)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap text-muted-foreground">{money(row.expenses)}</TableCell>
                  <TableCell
                    className={cn(
                      "text-right whitespace-nowrap",
                      row.losses > 0 ? "text-berry" : "text-muted-foreground",
                    )}
                  >
                    {money(row.losses)}
                  </TableCell>
                  {hasOtherIncome ? (
                    <TableCell className="text-right whitespace-nowrap">{money(row.otherIncome)}</TableCell>
                  ) : null}
                  <TableCell
                    className={cn(
                      "text-right font-bold whitespace-nowrap",
                      profitClass(row.netProfit),
                    )}
                  >
                    {money(row.netProfit)}
                  </TableCell>
                  <TableCell className="text-right">{formatNumber(row.transactionCount)}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

type DetailItem = { label: string; amount: number };
type Source = { label: string; href: string };

/** Satu baris rincian; bila punya isi, barisnya bisa dibuka. */
function Line({
  sign,
  label,
  term,
  amount,
  items = [],
  children,
  sources = [],
  indent = false,
  strong = false,
  profit = false,
}: {
  sign?: "−" | "+" | "=";
  label: string;
  /** Istilah pembukuan, ditulis kecil di samping nama. */
  term?: string;
  amount: number;
  items?: DetailItem[];
  /** Isi khusus pengganti `items`. */
  children?: ReactNode;
  /** Halaman asal datanya, ditautkan saat baris dibuka. */
  sources?: Source[];
  indent?: boolean;
  strong?: boolean;
  profit?: boolean;
}) {
  const expandable = Boolean(children) || items.length > 0 || sources.length > 0;
  const row = (
    <>
      <span className={cn("min-w-0 flex-1 text-ink", strong && "font-bold")}>
        {sign ? (
          <span className="mr-1.5 inline-block w-3 text-muted-foreground">{sign}</span>
        ) : null}
        {label}
        {term ? (
          <span className="ml-1 text-sm font-normal text-muted-foreground">({term})</span>
        ) : null}
        {expandable ? (
          <ChevronDown className="ml-1 inline size-4 text-muted-foreground transition group-open:rotate-180" />
        ) : null}
      </span>
      <span
        className={cn(
          "shrink-0 tabular-nums",
          strong ? "font-bold" : "font-medium",
          profit ? profitClass(amount) : amount === 0 ? "text-muted-foreground" : "text-ink",
        )}
      >
        {money(amount)}
      </span>
    </>
  );
  const className = cn(
    "flex min-h-11 items-center gap-4 px-4 py-2.5 sm:px-5",
    indent && "pl-8 sm:pl-10",
    strong && "bg-canvas",
  );
  if (!expandable) return <div className={className}>{row}</div>;
  return (
    <details className="group">
      <summary
        className={cn(
          className,
          "cursor-pointer list-none hover:bg-canvas/60 [&::-webkit-details-marker]:hidden",
        )}
      >
        {row}
      </summary>
      {children ?? (items.length > 0 ? (
        <ul className="bg-canvas/60 py-1.5 pr-4 pl-14 text-sm sm:pr-5 sm:pl-16">
          {items.map((item, index) => (
            <li key={index} className="flex justify-between gap-4 py-1.5">
              <span className="min-w-0 break-words text-muted-foreground">{item.label}</span>
              <span className="shrink-0 text-ink tabular-nums">{money(item.amount)}</span>
            </li>
          ))}
        </ul>
      ) : null)}
      {sources.length > 0 ? (
        <p className="flex flex-wrap items-center gap-x-4 bg-canvas/60 pr-4 pb-1.5 pl-14 text-sm sm:pr-5 sm:pl-16">
          {sources.map((source) => (
            <Link
              key={source.href}
              href={source.href}
              className="inline-flex min-h-11 items-center gap-1 font-semibold text-brand-dark hover:underline"
            >
              {source.label}
              <ChevronRight className="size-4" />
            </Link>
          ))}
        </p>
      ) : null}
    </details>
  );
}

/** Nama, jumlah kirim, harga satuan, dan total barang dari gudang. */
function SupplyTable({
  items,
  kitchen,
}: {
  items: ProfitLossSupply[];
  kitchen: boolean;
}) {
  const columns = "sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_11rem_7rem] sm:gap-4";
  return (
    <div className="bg-canvas/60 py-1.5 pr-4 pl-14 text-sm sm:pr-5 sm:pl-16">
      <div className={cn("hidden py-1.5 font-semibold text-muted-foreground", columns)}>
        <span>Nama</span>
        <span className="text-right">{kitchen ? "Dipakai" : "Dikirim"}</span>
        <span className="text-right">Harga satuan</span>
        <span className="text-right">Total</span>
      </div>
      <ul>
        {items.map((item) => (
          <li
            key={`${item.name}|${item.unit}|${item.unitPrice}`}
            className={cn("flex flex-wrap justify-between gap-x-4 py-1.5 tabular-nums", columns)}
          >
            <span className="min-w-0 break-words text-ink">{item.name}</span>
            <span className="order-2 basis-full text-muted-foreground sm:hidden">
              {item.qtyLabel} · {formatRupiah(item.unitPrice)} per {item.unit}
            </span>
            <span className="hidden text-right text-ink sm:block">{item.qtyLabel}</span>
            <span className="hidden text-right text-muted-foreground sm:block">
              {formatRupiah(item.unitPrice)} / {item.unit}
            </span>
            <span className="text-right text-ink">{money(item.amount)}</span>
          </li>
        ))}
      </ul>
      <p className="py-1.5 text-muted-foreground">
        Harga satuan = harga rata-rata stok gudang saat {kitchen ? "dipakai" : "dikirim"}.
      </p>
    </div>
  );
}

async function ProfitLossDetail({
  filters,
  summary,
  title,
  can,
  owner,
}: {
  filters: FinanceFilters;
  summary: ProfitLossSummary;
  title: string;
  can: (permission: Permission) => boolean;
  owner: boolean;
}) {
  const query = new URLSearchParams({ from: filters.fromKey, to: filters.toKey });
  if (filters.businessUnitId) query.set("businessUnitId", filters.businessUnitId);
  if (filters.branchId) query.set("branchId", filters.branchId);
  const link = (permission: Permission, label: string, href: string): Source[] =>
    can(permission) ? [{ label, href }] : [];
  const report = (label: string, path: string) =>
    link("reports:view", label, `/admin/laporan/${path}?${query}`);
  const ledger = link("finance:view", "Buku kas umum", `${PATHNAME}/buku-kas?${query}`);
  const verified = new URLSearchParams({ status: "terverifikasi" });
  if (filters.branchId) verified.set("q", title);
  const settlements = link(
    "approvals:manage",
    "Terima setoran",
    `/admin/persetujuan/setoran?${verified}`,
  );
  const categorySources = (category: ProfitLossSummary["expenseCategories"][number]) => {
    if (category.categoryName === OUTLET_SUPPLY_LABEL) {
      return link("inventory:manage", "Permintaan gerobak", "/admin/produksi/permintaan-gerobak?tab=riwayat");
    }
    if (category.categoryName === KITCHEN_SUPPLY_LABEL) {
      return link("production:view", "Barang dipakai dapur", "/produksi/permintaan");
    }
    return [
      ...(category.source !== "GENERAL" ? report("Laporan pengeluaran", "pengeluaran") : []),
      ...(category.source !== "SHIFT" ? ledger : []),
    ];
  };
  const [payments, notes] = await Promise.all([
    getPaymentMethodBreakdown(filters),
    filters.branchId
      ? getProfitLossNotes({ ...filters, branchId: filters.branchId })
      : null,
  ]);
  const suppliesOf = (name: string) =>
    name === OUTLET_SUPPLY_LABEL
      ? summary.outletSupplyItems
      : name === KITCHEN_SUPPLY_LABEL
        ? summary.kitchenSupplyItems
        : [];
  const categoryItems = (name: string): DetailItem[] => {
    return (notes?.expenses ?? [])
      .filter(
        (note) => note.category.trim().toLowerCase() === name.trim().toLowerCase(),
      )
      .map((note) => ({
        label: `${dayFormat.format(note.at)} · ${note.description}`,
        amount: note.amount,
      }));
  };

  return (
    <>
      <section className="card divide-y divide-line/70 overflow-hidden">
        <h2 className="flex justify-between gap-4 px-4 py-3.5 font-display text-lg font-bold text-ink sm:px-5">
          <span>{periodLabel(filters.fromKey, filters.toKey)}</span>
          <span className="text-right">{title}</span>
        </h2>
        <Line
          label="Uang penjualan"
          term="Omzet"
          amount={summary.omzet}
          sources={[...report("Transaksi", "transaksi"), ...report("Pembayaran", "pembayaran")]}
        />
        {payments
          .filter((payment) => payment.grossAmount !== 0)
          .map((payment) => (
            <Line key={payment.key} indent label={payment.name} amount={payment.grossAmount} />
          ))}
        <Line
          sign="−"
          label="Modal barang yang terjual"
          term="HPP"
          amount={summary.totalHpp}
          sources={[
            ...report("Produk terjual", "produk"),
            ...link("master:manage", "Harga modal di Produk", "/admin/produk"),
            ...(owner ? [{ label: "Biaya & harga dapur", href: "/admin/biaya-dapur" }] : []),
          ]}
          items={summary.hppItems.map((item) => ({
            label: `${item.productName} · ${formatNumber(item.qty)} terjual × @${formatNumber(item.unitHpp)}${item.confirmed ? "" : " · modal belum dipastikan"}`,
            amount: item.amount,
          }))}
        />
        <Line sign="=" strong label="Untung dari jualan" term="Laba kotor" amount={summary.grossProfit} />
        {summary.expenseCategories.map((category) => (
          <Line
            key={category.categoryName}
            sign="−"
            indent
            label={category.categoryName}
            amount={category.amount}
            items={categoryItems(category.categoryName)}
            sources={categorySources(category)}
          >
            {suppliesOf(category.categoryName).length > 0 ? (
              <SupplyTable
                items={suppliesOf(category.categoryName)}
                kitchen={category.categoryName === KITCHEN_SUPPLY_LABEL}
              />
            ) : null}
          </Line>
        ))}
        <Line sign="−" indent label="Biaya QRIS & aplikasi" amount={summary.paymentFees} sources={link("master:manage", "Metode pembayaran", "/admin/metode-pembayaran")} />
        <Line
          sign="−"
          indent
          label="Uang laci kurang"
          amount={summary.cashShortage}
          sources={settlements}
          items={notes?.shortages.map((row) => ({
            label: `${dayFormat.format(row.at)} · ${row.staffName}`,
            amount: row.amount,
          }))}
        />
        <Line
          sign="−"
          indent
          label="Barang rusak"
          amount={summary.wasteCost}
          sources={report("Stok & sisa", "stok")}
          items={notes?.stock
            .filter((row) => row.wasteQty !== 0)
            .map((row) => ({
              label: `${row.name} · ${formatNumber(row.wasteQty)} pcs`,
              amount: row.wasteAmount,
            }))}
        />
        <Line
          sign="−"
          indent
          label="Barang hilang"
          amount={summary.missingStockCost}
          sources={report("Stok & sisa", "stok")}
          items={notes?.stock
            .filter((row) => row.qty !== 0)
            .map((row) => ({
              label: `${row.name} · ${row.qty > 0 ? "kurang" : "lebih"} ${formatNumber(Math.abs(row.qty))} pcs`,
              amount: row.amount,
            }))}
        />
        {summary.otherIncome !== 0 ? (
          <Line sign="+" indent label="Pemasukan lain" amount={summary.otherIncome} sources={ledger} />
        ) : null}
        <Line sign="=" strong profit label="Laba bersih" amount={summary.netProfit} />
      </section>
      {summary.cashOverage > 0 ? (
        <Notice>
          Uang laci lebih {formatRupiah(summary.cashOverage)}, tidak dihitung laba.{" "}
          {settlements.map((source) => (
            <Link key={source.href} href={source.href} className="font-semibold underline underline-offset-2">
              Periksa
            </Link>
          ))}
        </Notice>
      ) : null}
    </>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 px-1 text-sm text-[#8a6107]">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export default async function ProfitLossPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("finance:view");
  const params = await searchParams;
  const { filters, today, rangeWarning } = parseReportFilters(params);
  const showDetail = Boolean(filters.branchId) || params.rincian === "semua";
  const [summary, branchRows, branchOptions, businessUnitOptions] = await Promise.all([
    getProfitLossSummary(filters),
    showDetail ? [] : getProfitLossByBranch(filters),
    getCachedAllBranchOptions(),
    getCachedBusinessUnits(),
  ]);
  const branchName = branchOptions.find((b) => b.id === filters.branchId)?.name;
  const overview = new URLSearchParams({ from: filters.fromKey, to: filters.toKey });
  if (filters.businessUnitId) overview.set("businessUnitId", filters.businessUnitId);
  const hasSalary = summary.expenseCategories.some(
    (category) => category.categoryName === "Gaji bulanan",
  );

  return (
    <FinanceShell pathname={PATHNAME} filters={filters}>
      <PageHeader
        eyebrow="Keuangan"
        title="Laba rugi"
        actions={<FinanceExportLink type="profit-loss" filters={filters} />}
      />
      <FinanceFilterBar
        pathname={PATHNAME}
        filters={filters}
        today={today}
        rangeWarning={rangeWarning}
        branchOptions={branchOptions}
        businessUnitOptions={businessUnitOptions}
        extraParams={{
          rincian: showDetail && !filters.branchId ? "semua" : undefined,
        }}
      />

      {showDetail ? (
        <>
          <Link
            href={`${PATHNAME}?${overview}`}
            className={buttonClass({ variant: "secondary", size: "sm", className: "min-h-11 text-sm" })}
          >
            <ArrowLeft className="size-4" />
            Semua cabang
          </Link>
          <ProfitLossDetail
            filters={filters}
            summary={summary}
            can={(permission) => hasPermission(user.role, permission, user.permissions)}
            owner={user.role === "OWNER"}
            title={branchName ?? (filters.branchId ? "Satu cabang" : "Semua cabang")}
          />
        </>
      ) : branchRows.length === 0 ? (
        <EmptyState
          icon={<Coins className="size-5" />}
          title="Belum ada catatan"
          description="Tidak ada penjualan atau pengeluaran pada periode ini."
        />
      ) : (
        <BranchTable rows={branchRows} filters={filters} />
      )}

      <div className="space-y-1.5">
        {summary.unverifiedShiftCount > 0 ? (
          <Notice>
            {formatNumber(summary.unverifiedShiftCount)} setoran belum diterima, angka masih bisa berubah.
          </Notice>
        ) : null}
        {summary.pendingExpenses > 0 ? (
          <Notice>
            Pengeluaran {formatRupiah(summary.pendingExpenses)} belum disetujui, belum dihitung.
          </Notice>
        ) : null}
        {summary.zeroHppQty > 0 ? (
          <Notice>
            {formatNumber(summary.zeroHppQty)} barang terjual belum punya harga modal.{" "}
            <Link href="/admin/produk" className="font-semibold underline underline-offset-2">
              Lengkapi
            </Link>
          </Notice>
        ) : null}
        {hasSalary ? null : <Notice>Gaji bulanan penjaga gerobak belum dihitung.</Notice>}
      </div>
    </FinanceShell>
  );
}
