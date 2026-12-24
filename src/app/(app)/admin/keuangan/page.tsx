import type { Metadata } from "next";
import Link from "next/link";
import {
  CircleAlert,
  Coins,
  Landmark,
  PiggyBank,
  ReceiptText,
  TrendingDown,
  Wallet,
} from "lucide-react";
import {
  FinanceExportLink,
  FinanceFilterBar,
  FinanceShell,
} from "@/components/finance-page";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePermission } from "@/lib/auth";
import { formatNumber, formatRupiah } from "@/lib/format";
import { parseReportFilters } from "@/lib/report-filters";
import type { RawSearchParams } from "@/lib/data-table";
import { getProfitLossSummary } from "@/queries";
import {
  getCachedAllBranchOptions,
  getCachedBusinessUnits,
} from "@/queries/master-cache";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Laba rugi kasar",
};

const PATHNAME = "/admin/keuangan";

function MarginText({ value }: { value: number }) {
  return (
    <span
      className={cn(
        "font-semibold",
        value >= 0 ? "text-leaf" : "text-berry",
      )}
    >
      {value.toFixed(1)}%
    </span>
  );
}

export default async function ProfitLossPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("finance:view");
  const params = await searchParams;
  const { filters, today, rangeWarning } = parseReportFilters(params);
  const [summary, branchOptions, businessUnitOptions] = await Promise.all([
    getProfitLossSummary(filters),
    getCachedAllBranchOptions(),
    getCachedBusinessUnits(),
  ]);

  return (
    <FinanceShell
      pathname={PATHNAME}
      filters={filters}
    >
      <PageHeader
        eyebrow="Keuangan"
        title="Laba rugi kasar"
        description="Gambaran cepat omzet, HPP, biaya shift yang disetujui, dan biaya umum di luar shift. Angka bersifat kasar — bukan laporan pajak."
        actions={<FinanceExportLink type="profit-loss" filters={filters} />}
      />

      <FinanceFilterBar
        pathname={PATHNAME}
        filters={filters}
        today={today}
        branchOptions={branchOptions}
        businessUnitOptions={businessUnitOptions}
      />

      {rangeWarning ? (
        <p className="flex items-center gap-1.5 text-xs text-[#8a6107]">
          <CircleAlert className="size-3.5 shrink-0" />
          {rangeWarning}
        </p>
      ) : null}

      {summary.zeroHppQty > 0 ? (
        <section className="flex items-start gap-3 rounded-2xl border border-sun/40 bg-sun-soft px-4 py-3 text-sm leading-relaxed text-[#8a6107]">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-bold">
              {formatNumber(summary.zeroHppQty)} item dari{" "}
              {summary.zeroHppProductCount} produk terjual tanpa HPP.
            </p>
            <p className="mt-0.5">
              Laba kotor bisa terlihat lebih tinggi dari sebenarnya.{" "}
              <Link
                href="/admin/produk"
                className="font-semibold underline underline-offset-2 hover:text-ink"
              >
                Lengkapi HPP di halaman Produk
              </Link>
              .
            </p>
          </div>
        </section>
      ) : null}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Omzet penjualan"
          value={formatRupiah(summary.omzet)}
          icon={<Coins className="size-4" />}
          accent="brand"
          hint="Transaksi selesai, tanpa yang sudah dibatalkan."
        />
        <StatCard
          label="Total HPP"
          value={formatRupiah(summary.totalHpp)}
          icon={<ReceiptText className="size-4" />}
          accent="neutral"
          hint="Snapshot HPP saat transaksi dibuat."
        />
        <StatCard
          label="Laba kotor"
          value={formatRupiah(summary.grossProfit)}
          icon={<TrendingDown className="size-4" />}
          accent="leaf"
          change={<MarginText value={summary.grossMarginPct} />}
          hint="Omzet dikurangi total HPP."
        />
        <StatCard
          label="Total biaya"
          value={formatRupiah(summary.totalExpenses)}
          icon={<Wallet className="size-4" />}
          accent="sun"
          hint={`Shift disetujui ${formatRupiah(summary.shiftExpenses)} · umum ${formatRupiah(summary.generalExpenses)} · barang pendukung ${formatRupiah(summary.supplyExpenses)}.`}
        />
        <StatCard
          label="Pemasukan lain"
          value={formatRupiah(summary.otherIncome)}
          icon={<PiggyBank className="size-4" />}
          accent="brand"
          hint="Catatan pemasukan umum di buku kas."
        />
        <StatCard
          label="Estimasi laba bersih kasar"
          value={formatRupiah(summary.netProfit)}
          icon={<Landmark className="size-4" />}
          accent={summary.netProfit >= 0 ? "dark" : "sun"}
          change={<MarginText value={summary.netMarginPct} />}
          hint="Laba kotor + pemasukan lain − total biaya."
        />
      </section>

      {summary.stockPurchases > 0 ? (
        <section className="flex items-start gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-sm leading-relaxed text-muted-foreground">
          <ReceiptText className="mt-0.5 size-4 shrink-0" />
          <p>
            Belanja barang{" "}
            <strong className="text-ink">
              {formatRupiah(summary.stockPurchases)}
            </strong>{" "}
            tidak masuk total biaya karena masih menjadi stok. Bahan produksi
            dihitung lewat HPP saat produk terjual, barang pendukung dihitung
            saat dikirim ke gerobak atau dapur. Uang keluarnya tetap tercatat di{" "}
            <Link
              href="/admin/keuangan/arus-kas"
              className="font-semibold underline underline-offset-2 hover:text-ink"
            >
              Arus kas
            </Link>
            .
          </p>
        </section>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Laba kotor per produk
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Urut omzet terbesar. HPP memakai snapshot saat transaksi.
            </p>
          </div>
          <Badge tone="neutral" className="px-2 py-0.5 text-xs">
            {summary.products.length} produk
          </Badge>
        </div>
        {summary.products.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Coins className="size-5" />}
              title="Belum ada penjualan"
              description="Tidak ada transaksi selesai pada periode dan cabang ini."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Produk</TableHead>
                  <TableHead className="text-right">Qty</TableHead>
                  <TableHead className="text-right">Omzet</TableHead>
                  <TableHead className="text-right">HPP</TableHead>
                  <TableHead className="text-right">Laba kotor</TableHead>
                  <TableHead className="text-right">Margin</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {summary.products.map((product) => (
                  <TableRow key={product.productKey}>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-ink">
                          {product.productName}
                        </span>
                        {product.hasZeroHpp ? (
                          <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                            HPP 0
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">{formatNumber(product.qtySold)}</TableCell>
                    <TableCell className="text-right">{formatRupiah(product.omzet)}</TableCell>
                    <TableCell className="text-right">{formatRupiah(product.totalHpp)}</TableCell>
                    <TableCell className="text-right">
                      <span
                        className={cn(
                          "font-bold",
                          product.grossProfit >= 0 ? "text-ink" : "text-berry",
                        )}
                      >
                        {formatRupiah(product.grossProfit)}
                      </span>
                    </TableCell>
                    <TableCell className="text-right">
                      <MarginText value={product.marginPct} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Ringkasan biaya per kategori
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Gabungan pengeluaran shift (disetujui) dan pengeluaran umum aktif.
            </p>
          </div>
          <Badge tone="neutral" className="px-2 py-0.5 text-xs">
            {summary.expenseCategories.length} kategori
          </Badge>
        </div>
        {summary.expenseCategories.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Wallet className="size-5" />}
              title="Belum ada biaya tercatat"
              description="Pengeluaran shift yang disetujui dan transaksi umum akan muncul di sini."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {summary.expenseCategories.map((category) => (
              <li
                key={category.categoryName}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm font-semibold text-ink">
                    {category.categoryName}
                  </span>
                  <Badge
                    tone={category.source === "SHIFT" ? "neutral" : "brand"}
                    className="px-1.5 py-0.5 text-xs"
                  >
                    {category.source === "SHIFT"
                      ? "Shift"
                      : category.source === "GENERAL"
                        ? "Umum"
                        : "Gabungan"}
                  </Badge>
                </div>
                <span className="shrink-0 font-bold text-berry">
                  {formatRupiah(category.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </FinanceShell>
  );
}
