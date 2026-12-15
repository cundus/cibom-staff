import type { Metadata } from "next";
import Link from "next/link";
import {
  Factory,
  PackageCheck,
  PackageOpen,
  SlidersHorizontal,
  Undo2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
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
import {
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDate, formatNumber, jakartaDateKey } from "@/lib/format";
import {
  returnBranchName,
  STOCK_SOURCES,
  type StockSource,
} from "@/lib/inventory";
import { hasPermission } from "@/lib/permissions";
import { addDays, parseReportFilters } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import {
  getKitchenStockSummary,
  listProductionBatches,
} from "@/queries/production-batches";
import { VoidReturnButton } from "./void-return-button";

export const metadata: Metadata = {
  title: "Stok dagangan",
};

const PATHNAME = "/admin/produksi/stok";

const SOURCE_COPY: Record<
  StockSource,
  { tab: string; date: string; qtyIn: string; empty: string; hint: string }
> = {
  PRODUCTION: {
    tab: "Stok dari produksi",
    date: "Tanggal produksi",
    qtyIn: "Jumlah jadi",
    empty: "Belum ada stok dari produksi",
    hint: "Stok masuk otomatis setelah produksi dicatat di Ruang produksi.",
  },
  RETURN: {
    tab: "Stok dari retur",
    date: "Tanggal shift",
    qtyIn: "Jumlah retur",
    empty: "Belum ada stok dari retur",
    hint: "Retur masuk saat setoran shift diverifikasi dengan opsi kembali ke dapur.",
  },
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ProductStockPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("production:view");
  const canOperate = hasPermission(
    user.role,
    "production:operate",
    user.permissions,
  );

  const params = await searchParams;
  const today = jakartaDateKey();
  const { filters } = parseReportFilters({
    from: firstValue(params.from) ?? addDays(today, -29),
    to: firstValue(params.to) ?? today,
  });
  const rawSource = firstValue(params.source);
  const source =
    STOCK_SOURCES.find((item) => item === rawSource) ?? "PRODUCTION";
  const onlyRemaining = firstValue(params.sisa) === "1";
  const copy = SOURCE_COPY[source];

  const state = parseTableParams(params, {
    sortKeys: ["productionDate"] as const,
    defaultSort: { key: "productionDate", dir: "desc" },
    pageSizes: [25, 50, 100],
    defaultPageSize: 25,
  });

  const [stock, batches] = await Promise.all([
    getKitchenStockSummary(),
    listProductionBatches({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      source,
      onlyRemaining,
      page: state.page,
      pageSize: state.pageSize,
    }),
  ]);

  const totals = stock.reduce(
    (sum, row) => ({
      all: sum.all + row.totalQty,
      production: sum.production + row.productionQty,
      returned: sum.returned + row.returnQty,
    }),
    { all: 0, production: 0, returned: 0 },
  );
  const pageHref = (page: number) =>
    tableHref(PATHNAME, params, {
      [state.keys.page]: page > 1 ? page : null,
    });

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Gudang"
        title="Stok dagangan"
        description="Produk jadi di dapur yang siap dikirim ke cabang, dipisahkan antara hasil produksi dan retur sisa jualan."
      />

      <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-3">
        <StatCard
          label="Total siap kirim"
          value={`${formatNumber(totals.all)} pcs`}
          hint={`${formatNumber(stock.length)} produk tersedia di dapur.`}
          icon={<PackageCheck className="size-4" />}
          accent="leaf"
        />
        <StatCard
          label="Dari produksi"
          value={`${formatNumber(totals.production)} pcs`}
          hint="Sisa hasil produksi dapur."
          icon={<Factory className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Dari retur"
          value={`${formatNumber(totals.returned)} pcs`}
          hint="Sisa layak jual yang kembali dari cabang."
          icon={<Undo2 className="size-4" />}
          accent="sun"
        />
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-base font-bold text-ink">
            Stok saat ini per produk
          </h2>
        </div>
        {stock.length > 0 ? (
          <Table>
            <TableHeader className="bg-[#fffaf3]">
              <TableRow className="border-line/70 hover:bg-transparent">
                <TableHead className="px-4 py-3">Produk</TableHead>
                <TableHead className="px-3 py-3 text-right">Produksi</TableHead>
                <TableHead className="px-3 py-3 text-right">Retur</TableHead>
                <TableHead className="px-4 py-3 text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {stock.map((row) => (
                <TableRow key={row.productId} className="border-line/70">
                  <TableCell className="px-4 py-3">
                    <p className="font-semibold text-ink">{row.productName}</p>
                    <p className="text-xs text-muted-foreground">
                      {row.businessUnitName ?? "Umum"}
                    </p>
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right">
                    {formatNumber(row.productionQty)}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right">
                    {formatNumber(row.returnQty)}
                  </TableCell>
                  <TableCell className="px-4 py-3 text-right font-bold text-ink">
                    {formatNumber(row.totalQty)} pcs
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<PackageOpen className="size-5" />}
              title="Stok dapur kosong"
              description="Stok bertambah dari pencatatan produksi atau retur cabang."
            />
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <nav
          aria-label="Asal stok"
          className="grid grid-cols-2 border-b border-line/80"
        >
          {STOCK_SOURCES.map((item) => (
            <Link
              key={item}
              href={tableHref(PATHNAME, params, {
                source: item,
                [state.keys.page]: null,
              })}
              scroll={false}
              aria-current={item === source ? "page" : undefined}
              className={cn(
                "border-b-2 px-3 py-3.5 text-center text-sm font-bold transition",
                item === source
                  ? "border-brand text-brand"
                  : "border-transparent text-muted-foreground hover:text-ink",
              )}
            >
              {SOURCE_COPY[item].tab}
            </Link>
          ))}
        </nav>

        <form
          method="get"
          action={PATHNAME}
          className="grid gap-2.5 border-b border-line/80 p-3.5 sm:grid-cols-4 sm:items-end sm:p-4"
        >
          <input type="hidden" name="source" value={source} />
          <div>
            <label
              htmlFor="from"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Dari tanggal
            </label>
            <Input
              id="from"
              name="from"
              type="date"
              defaultValue={filters.fromKey}
              className="min-h-10 rounded-lg text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="to"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Sampai tanggal
            </label>
            <Input
              id="to"
              name="to"
              type="date"
              defaultValue={filters.toKey}
              className="min-h-10 rounded-lg text-xs"
            />
          </div>
          <div>
            <label
              htmlFor="sisa"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Tampilkan
            </label>
            <Select
              id="sisa"
              name="sisa"
              defaultValue={onlyRemaining ? "1" : ""}
              className="min-h-10 rounded-lg text-xs"
            >
              <option value="">Semua riwayat</option>
              <option value="1">Yang masih ada stok</option>
            </Select>
          </div>
          <button type="submit" className={buttonClass({ size: "md" })}>
            <SlidersHorizontal className="size-4" />
            Terapkan
          </button>
        </form>

        {batches.rows.length > 0 ? (
          <Table className="min-w-[680px]">
            <TableHeader className="bg-[#fffaf3]">
              <TableRow className="border-line/70 hover:bg-transparent">
                <TableHead className="px-4 py-3">{copy.date}</TableHead>
                <TableHead className="px-3 py-3">Produk</TableHead>
                {source === "RETURN" ? (
                  <TableHead className="px-3 py-3">Cabang asal</TableHead>
                ) : null}
                <TableHead className="px-3 py-3 text-right">
                  {copy.qtyIn}
                </TableHead>
                <TableHead className="px-3 py-3 text-right">Sisa</TableHead>
                <TableHead className="px-4 py-3">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {batches.rows.map((batch) => {
                const branchName = returnBranchName(batch.note);
                const canVoid =
                  source === "RETURN" &&
                  canOperate &&
                  batch.status === "ACTIVE" &&
                  batch.qtyRemaining === batch.qtyProduced;
                return (
                  <TableRow key={batch.id} className="border-line/70">
                    <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                      {formatDate(batch.productionDate)}
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <p className="font-semibold text-ink">
                        {batch.productName}
                      </p>
                      <p className="font-mono text-xs text-muted-foreground">
                        {batch.batchCode}
                      </p>
                    </TableCell>
                    {source === "RETURN" ? (
                      <TableCell className="px-3 py-3">
                        {branchName ?? "—"}
                      </TableCell>
                    ) : null}
                    <TableCell className="px-3 py-3 text-right">
                      {formatNumber(batch.qtyProduced)} pcs
                    </TableCell>
                    <TableCell className="px-3 py-3 text-right font-bold text-ink">
                      {formatNumber(batch.qtyRemaining)} pcs
                    </TableCell>
                    <TableCell className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        {batch.status === "VOID" ? (
                          <Badge tone="danger">Dibatalkan</Badge>
                        ) : batch.qtyRemaining > 0 ? (
                          <Badge tone="success">Tersedia</Badge>
                        ) : (
                          <Badge tone="neutral">Habis dikirim</Badge>
                        )}
                        {canVoid ? (
                          <VoidReturnButton
                            batchId={batch.id}
                            batchCode={batch.batchCode}
                            productName={batch.productName}
                            branchName={branchName}
                            qty={batch.qtyRemaining}
                          />
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<PackageOpen className="size-5" />}
              title={copy.empty}
              description={copy.hint}
            />
          </div>
        )}

        {batches.pageCount > 1 ? (
          <div className="flex items-center justify-between border-t border-line/80 px-4 py-3 text-xs text-muted-foreground sm:px-5">
            <span>
              Halaman {batches.page} dari {batches.pageCount}
            </span>
            <div className="flex gap-1.5">
              {batches.page > 1 ? (
                <Link
                  href={pageHref(batches.page - 1)}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  Sebelumnya
                </Link>
              ) : null}
              {batches.page < batches.pageCount ? (
                <Link
                  href={pageHref(batches.page + 1)}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  Berikutnya
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
