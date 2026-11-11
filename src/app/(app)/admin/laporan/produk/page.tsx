import type { Metadata } from "next";
import { Cookie } from "lucide-react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { ReportDetailPage } from "@/components/report-page";
import { Badge } from "@/components/ui/badge";
import { requireAdmin } from "@/lib/auth";
import {
  paginateInMemory,
  parseTableParams,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { getReportProducts } from "@/queries";
import { getReportContext } from "@/services/reports";

export const metadata: Metadata = {
  title: "Produk terjual · Laporan",
};

const PATHNAME = "/admin/laporan/produk";
const SORT_KEYS = ["productName", "quantity", "transactionCount", "revenue"] as const;

type ProductRow = Awaited<ReturnType<typeof getReportProducts>>[number] & {
  rank: number;
  share: number;
};

const columns: DataTableColumn<ProductRow>[] = [
  {
    id: "productName",
    header: "Produk",
    sortKey: "productName",
    cell: (product) => (
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-6 shrink-0 place-items-center rounded-md bg-[#f5ede4] text-[9px] font-bold text-[#846d59]">
          {product.rank}
        </span>
        <div className="min-w-0">
          <p className="truncate font-semibold">{product.productName}</p>
          <Badge tone="neutral" className="mt-1 px-1.5 py-0.5 text-[8px] sm:hidden">
            {product.category}
          </Badge>
        </div>
      </div>
    ),
  },
  {
    id: "category",
    header: "Kategori",
    hideBelow: "sm",
    cell: (product) => (
      <Badge tone="neutral" className="px-1.5 py-0.5 text-[9px]">
        {product.category}
      </Badge>
    ),
  },
  {
    id: "quantity",
    header: "Terjual",
    sortKey: "quantity",
    sortFirst: "desc",
    align: "right",
    cell: (product) => (
      <>
        <span className="font-bold">{product.quantity} pcs</span>
        <span className="mt-1 ml-auto block h-1 w-16 overflow-hidden rounded-full bg-[#f4e9dd]">
          <span
            className="block h-full rounded-full bg-gradient-to-r from-brand to-[#ffa571]"
            style={{ width: `${Math.max(4, product.share)}%` }}
          />
        </span>
      </>
    ),
  },
  {
    id: "transactionCount",
    header: "Transaksi",
    sortKey: "transactionCount",
    sortFirst: "desc",
    align: "right",
    hideBelow: "md",
    cell: (product) => product.transactionCount,
  },
  {
    id: "revenue",
    header: "Omzet",
    sortKey: "revenue",
    sortFirst: "desc",
    align: "right",
    cell: (product) => <span className="font-semibold">{formatRupiah(product.revenue)}</span>,
  },
];

export default async function ReportProductsPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const context = await getReportContext(params);
  const state = parseTableParams(params, {
    sortKeys: SORT_KEYS,
    defaultSort: { key: "quantity", dir: "desc" },
    pageSizes: [25, 50, 100],
  });
  const products = await getReportProducts(context.filters);
  const maxQuantity = Math.max(...products.map((p) => p.quantity), 1);
  const ranked: ProductRow[] = products.map((product, index) => ({
    ...product,
    rank: index + 1,
    share: (product.quantity / maxQuantity) * 100,
  }));
  const { rows, total } = paginateInMemory(ranked, state, {
    sortValues: {
      productName: (p) => p.productName,
      quantity: (p) => p.quantity,
      transactionCount: (p) => p.transactionCount,
      revenue: (p) => p.revenue,
    },
    searchText: (p) => `${p.productName} ${p.category}`,
  });
  const totalQuantity = products.reduce((sum, p) => sum + p.quantity, 0);

  return (
    <ReportDetailPage
      pathname={PATHNAME}
      title="Produk terjual"
      description="Jumlah terjual dan omzet per produk. Peringkat berdasarkan jumlah terjual."
      context={context}
      exportType="produk"
    >
      <DataTable
        title="Semua produk"
        description={`${total} produk · ${totalQuantity} pcs terjual`}
        columns={columns}
        rows={rows}
        total={total}
        state={state}
        pathname={PATHNAME}
        searchParams={params}
        getRowKey={(product) => product.productName}
        search={{ placeholder: "Cari nama produk atau kategori" }}
        showPageSize
        empty={{
          icon: <Cookie className="size-5" />,
          title: "Belum ada penjualan",
          description: "Data produk akan muncul setelah ada transaksi.",
        }}
      />
    </ReportDetailPage>
  );
}
