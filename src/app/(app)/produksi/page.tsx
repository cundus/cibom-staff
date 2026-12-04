import type { Metadata } from "next";
import { Boxes, Cookie, Factory, Info, PackageCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import { formatDate, formatNumber } from "@/lib/format";
import { getProductionOverview } from "@/queries";

export const metadata: Metadata = {
  title: "Ruang produksi",
};

export default async function ProductionPage() {
  await requirePermission("production:view");
  const data = await getProductionOverview();

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Produksi"
        title="Ruang produksi"
        description="Acuan kebutuhan produksi dari penjualan: produk aktif dan jumlah yang terjual hari ini serta 7 hari terakhir."
        actions={
          <Badge tone="neutral" className="px-2.5 py-1 text-xs">
            <Factory className="size-3.5" />
            {formatDate(new Date(), {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </Badge>
        }
      />

      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Produk aktif"
          value={formatNumber(data.totals.productsActive)}
          icon={<Cookie className="size-4" />}
          accent="brand"
          hint="Katalog yang siap diproduksi & dijual."
        />
        <StatCard
          label="Terjual hari ini"
          value={`${formatNumber(data.totals.itemsSoldToday)} pcs`}
          icon={<PackageCheck className="size-4" />}
          accent="leaf"
          hint="Total item dari transaksi selesai hari ini."
        />
        <StatCard
          label="Terjual 7 hari"
          value={`${formatNumber(data.totals.itemsSoldWeek)} pcs`}
          icon={<Boxes className="size-4" />}
          accent="sun"
          hint={`Rentang ${data.weekStart} s/d ${data.today}.`}
        />
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-sky-100 bg-sky-50/70 px-4 py-3 text-sm leading-relaxed text-sky-900">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          Modul pencatatan produksi & bahan baku akan ditambahkan pada tahap
          berikutnya. Untuk sementara halaman ini bersifat read-only sebagai
          acuan jumlah produksi.
        </p>
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Produk terjual
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Diringkas per produk, 7 hari terakhir.
            </p>
          </div>
          <Badge tone="neutral">{data.sold.length} produk</Badge>
        </div>

        {data.sold.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<PackageCheck className="size-5" />}
              title="Belum ada penjualan"
              description="Jumlah produk terjual akan muncul setelah ada transaksi selesai."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {data.sold.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {row.productName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatNumber(row.todayQty)} pcs hari ini
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#f5ede4] px-2.5 py-1 text-xs font-bold text-[#755f4f]">
                  {formatNumber(row.weekQty)} pcs / 7 hari
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Katalog produk aktif
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Nama, kategori, dan status produk.
            </p>
          </div>
          <Badge tone="success">{data.catalog.length} aktif</Badge>
        </div>

        {data.catalog.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Cookie className="size-5" />}
              title="Belum ada produk aktif"
              description="Tambahkan produk dari menu Data master → Produk."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {data.catalog.map((product) => (
              <li
                key={product.id}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {product.name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {product.category}
                  </p>
                </div>
                <Badge tone="success" className="px-1.5 py-0.5 text-xs">
                  Aktif
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
