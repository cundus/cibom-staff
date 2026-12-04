import type { Metadata } from "next";
import Link from "next/link";
import { Boxes, PackageCheck, PackageOpen, Percent } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { Badge } from "@/components/ui/badge";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getReportStock } from "@/queries";
import { getReportContext, sellThroughPercent } from "@/services/reports";

export const metadata: Metadata = {
  title: "Stok & sisa · Laporan",
};

const PATHNAME = "/admin/laporan/stok";
const SORT_KEYS = [
  "productName",
  "openingStock",
  "restockedQty",
  "soldQty",
  "remaining",
  "physicalStock",
  "stockDifference",
  "sellThrough",
  "remainingValue",
  "soldOutShifts",
] as const;

type StockRow = Awaited<ReturnType<typeof getReportStock>>[number] & {
  sellThrough: number;
};

const percentFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

const columns: DataTableColumn<StockRow>[] = [
  {
    id: "productName",
    header: "Produk",
    sortKey: "productName",
    cell: (row) => (
      <div className="min-w-0">
        <p className="truncate font-semibold">{row.productName}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <Badge tone="neutral" className="px-1.5 py-0.5 text-xs">
            {row.category}
          </Badge>
          {row.branchName ? <span className="truncate">{row.branchName}</span> : null}
          {row.activeShifts > 0 ? (
            <span>· {row.activeShifts} shift masih aktif</span>
          ) : null}
        </p>
      </div>
    ),
  },
  {
    id: "openingStock",
    header: "Stok awal",
    sortKey: "openingStock",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (row) => row.openingStock,
  },
  {
    id: "restockedQty",
    header: "Restock",
    sortKey: "restockedQty",
    sortFirst: "desc",
    align: "right",
    hideBelow: "sm",
    cell: (row) => (
      <span className={cn(row.restockedQty === 0 && "text-muted-foreground")}>
        {row.restockedQty === 0 ? "—" : `+${row.restockedQty}`}
      </span>
    ),
  },
  {
    id: "soldQty",
    header: "Terjual",
    sortKey: "soldQty",
    sortFirst: "desc",
    align: "right",
    hideBelow: "sm",
    cell: (row) => <span className="font-semibold">{row.soldQty}</span>,
  },
  {
    id: "remaining",
    header: "Sisa catatan",
    sortKey: "remaining",
    sortFirst: "desc",
    align: "right",
    cell: (row) => (
      <span className={cn("font-semibold", row.remaining === 0 && "text-muted-foreground")}>
        {row.remaining}
      </span>
    ),
  },
  {
    id: "physicalStock",
    header: "Retur, waste & selisih",
    sortKey: "stockDifference",
    align: "right",
    cell: (row) =>
      row.countedShifts > 0 ? (
        <>
          <span className="font-semibold">
            Retur {row.physicalStock}
            {row.wasteQty > 0 ? ` · waste ${row.wasteQty}` : ""}
          </span>
          <span
            className={cn(
              "block text-xs font-semibold",
              row.stockDifference === 0
                ? "text-leaf"
                : row.stockDifference < 0
                  ? "text-berry"
                  : "text-[#8a6107]",
            )}
          >
            {row.stockDifference === 0
              ? "Sesuai"
              : `${row.stockDifference > 0 ? `+${row.stockDifference}` : row.stockDifference} (${formatRupiah(row.stockDifferenceValue)})`}
          </span>
        </>
      ) : (
        <span className="text-xs text-muted-foreground">Belum dihitung</span>
      ),
  },
  {
    id: "sellThrough",
    header: "Laku",
    sortKey: "sellThrough",
    sortFirst: "desc",
    align: "right",
    cell: (row) => (
      <>
        <span className="font-bold">{percentFormat.format(row.sellThrough)}%</span>
        <span className="mt-1 ml-auto block h-1 w-16 overflow-hidden rounded-full bg-[#f4e9dd]">
          <span
            className="block h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
            style={{ width: `${Math.min(100, row.sellThrough)}%` }}
          />
        </span>
      </>
    ),
  },
  {
    id: "remainingValue",
    header: "Nilai sisa",
    sortKey: "remainingValue",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (row) => (
      <span className={cn(row.remainingValue === 0 ? "text-muted-foreground" : "text-berry")}>
        {formatRupiah(row.remainingValue)}
      </span>
    ),
  },
  {
    id: "soldOutShifts",
    header: "Habis",
    sortKey: "soldOutShifts",
    sortFirst: "desc",
    align: "right",
    hideBelow: "lg",
    cell: (row) => (
      <>
        <span className="font-semibold">{row.soldOutShifts}</span>
        <span className="block text-xs text-muted-foreground">
          dari {row.shiftCount} shift
        </span>
      </>
    ),
  },
];

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ReportStockPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("reports:view");
  const params = await searchParams;
  const context = await getReportContext(params);
  const perBranch = firstValue(params.per) === "cabang";
  const state = parseTableParams(params, {
    sortKeys: SORT_KEYS,
    defaultSort: { key: "remainingValue", dir: "desc" },
  });
  const stock = await getReportStock(context.filters, { perBranch });
  const withRate: StockRow[] = stock.map((row) => ({
    ...row,
    sellThrough: sellThroughPercent(row.soldQty, row.totalStock),
  }));
  const { rows, total } = paginateInMemory(withRate, state, {
    sortValues: {
      productName: (r) => r.productName,
      openingStock: (r) => r.openingStock,
      restockedQty: (r) => r.restockedQty,
      soldQty: (r) => r.soldQty,
      remaining: (r) => r.remaining,
      physicalStock: (r) => (r.countedShifts > 0 ? r.physicalStock : -1),
      stockDifference: (r) => r.stockDifference,
      sellThrough: (r) => r.sellThrough,
      remainingValue: (r) => r.remainingValue,
      soldOutShifts: (r) => r.soldOutShifts,
    },
    searchText: (r) => `${r.productName} ${r.category} ${r.branchName ?? ""}`,
  });

  const totals = stock.reduce(
    (sum, r) => ({
      openingStock: sum.openingStock + r.openingStock,
      restockedQty: sum.restockedQty + r.restockedQty,
      totalStock: sum.totalStock + r.totalStock,
      soldQty: sum.soldQty + r.soldQty,
      remaining: sum.remaining + r.remaining,
      remainingValue: sum.remainingValue + r.remainingValue,
      physicalStock: sum.physicalStock + r.physicalStock,
      wasteQty: sum.wasteQty + r.wasteQty,
      stockDifference: sum.stockDifference + r.stockDifference,
      stockDifferenceValue: sum.stockDifferenceValue + r.stockDifferenceValue,
    }),
    {
      openingStock: 0,
      restockedQty: 0,
      totalStock: 0,
      soldQty: 0,
      remaining: 0,
      remainingValue: 0,
      physicalStock: 0,
      wasteQty: 0,
      stockDifference: 0,
      stockDifferenceValue: 0,
    },
  );
  const overallRate = sellThroughPercent(totals.soldQty, totals.totalStock);

  const viewTabs = [
    { label: "Per produk", value: null },
    { label: "Per cabang", value: "cabang" },
  ] as const;

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Stok & sisa"
      description="Stok awal + restock, terjual, sisa tercatat, retur layak jual, waste, dan hasil hitung fisik saat tutup shift pada periode ini."
      context={context}
      exportType="stok"
      extraParams={{ per: perBranch ? "cabang" : undefined }}
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        <StatCard
          label="Stok awal + restock"
          value={`${totals.totalStock} pcs`}
          icon={<Boxes className="size-4" />}
          hint={`${totals.openingStock} awal · ${totals.restockedQty} restock`}
        />
        <StatCard
          label="Terjual"
          value={`${totals.soldQty} pcs`}
          icon={<PackageCheck className="size-4" />}
          accent="leaf"
          hint={`Sisa tercatat ${totals.remaining} pcs`}
        />
        <StatCard
          label="Persentase laku"
          value={`${percentFormat.format(overallRate)}%`}
          icon={<Percent className="size-4" />}
          accent="sun"
          hint="Terjual dibagi stok awal"
        />
        <StatCard
          label="Selisih stok fisik"
          value={
            totals.stockDifference === 0
              ? "0 pcs"
              : `${totals.stockDifference > 0 ? `+${totals.stockDifference}` : totals.stockDifference} pcs`
          }
          icon={<PackageOpen className="size-4" />}
          accent={totals.stockDifference === 0 ? "leaf" : "sun"}
          hint={
            totals.stockDifference === 0
              ? `Nilai sisa ${formatRupiah(totals.remainingValue)}`
              : `Nilai selisih ${formatRupiah(totals.stockDifferenceValue)}`
          }
        />
      </div>

      <DataTable
        title={perBranch ? "Stok per produk dan cabang" : "Stok per produk"}
        description={`${total} baris`}
        actions={
          <div className="flex rounded-full border border-line bg-white p-0.5">
            {viewTabs.map((tab) => {
              const active = perBranch === (tab.value === "cabang");
              return (
                <Link
                  key={tab.label}
                  href={tableHref(PATHNAME, params, {
                    per: tab.value,
                    [state.keys.page]: null,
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
        }
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(row) => `${row.productKey}:${row.branchId ?? ""}`}
        search={{ placeholder: perBranch ? "Cari produk, kategori, atau cabang" : "Cari produk atau kategori" }}
        showPageSize
        empty={{
          icon: <Boxes className="size-5" />,
          title: "Belum ada data stok",
          description: "Data muncul setelah ada shift yang dibuka pada periode ini.",
        }}
      />
    </ReportDetailPage>
  );
}
