import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CircleAlert,
  Coins,
  Package,
  ReceiptText,
  ShoppingBasket,
  SlidersHorizontal,
  TriangleAlert,
  Wallet,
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
import { requireAnyPermission } from "@/lib/auth";
import { formatNumber, formatRupiah, jakartaDateKey } from "@/lib/format";
import {
  CONSUMABLE_EXPENSE_CATEGORY_KEYWORDS,
  rawMaterialCategoryLabel,
} from "@/lib/inventory";
import { addDays, parseReportFilters } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import { listActiveBusinessUnits } from "@/queries/business-units";
import { getConsumablesReport } from "@/queries/inventory-reports";

export const metadata: Metadata = {
  title: "Biaya consumables",
};

const PATHNAME = "/admin/produksi/consumables";

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function varianceLabel(variancePct: number) {
  if (variancePct === 0) return "0%";
  return `${variancePct > 0 ? "+" : ""}${formatNumber(variancePct)}%`;
}

export default async function ConsumablesReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAnyPermission(["reports:view", "finance:view"]);

  const params = await searchParams;
  const today = jakartaDateKey();
  const defaultFrom = addDays(today, -29);
  const { filters } = parseReportFilters({
    from: firstValue(params.from) ?? defaultFrom,
    to: firstValue(params.to) ?? today,
    businessUnitId: firstValue(params.businessUnitId),
  });

  const [report, businessUnits] = await Promise.all([
    getConsumablesReport({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      businessUnitId: filters.businessUnitId,
    }),
    listActiveBusinessUnits(),
  ]);

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Pantau"
        title="Biaya consumables per pcs"
        description="Biaya bahan pendukung & kemasan (minyak goreng, bumbu, plastik, gas, kemasan) dibandingkan pcs terjual tiap cabang, dengan benchmark rata-rata seluruh cabang untuk mendeteksi pemborosan."
      />

      <section className="card p-3.5 sm:p-4">
        <form
          method="get"
          action={PATHNAME}
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
        >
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
              htmlFor="businessUnitId"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Unit usaha
            </label>
            <Select
              id="businessUnitId"
              name="businessUnitId"
              defaultValue={filters.businessUnitId ?? ""}
              className="min-h-10 rounded-lg text-xs"
            >
              <option value="">Semua unit</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className={buttonClass({ size: "md", className: "px-4" })}
            >
              <SlidersHorizontal className="size-4" />
              Terapkan filter
            </button>
            <Link
              href={PATHNAME}
              className={buttonClass({ variant: "ghost", size: "md" })}
            >
              Reset
            </Link>
          </div>
        </form>
      </section>

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Belanja pusat"
          value={formatRupiah(report.centralConsumablesCost)}
          hint="Menjadi biaya saat barangnya dikirim ke gerobak atau dapur."
          icon={<ShoppingBasket className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Consumables cabang"
          value={formatRupiah(report.branchConsumablesCost)}
          hint="Kiriman gudang ditambah pengeluaran shift yang disetujui."
          icon={<Wallet className="size-4" />}
          accent="sun"
        />
        <StatCard
          label="Total item terjual"
          value={`${formatNumber(report.totalItemsSold)} pcs`}
          hint="Jumlah pcs dari transaksi COMPLETED pada periode ini."
          icon={<ReceiptText className="size-4" />}
          accent="leaf"
        />
        <StatCard
          label="Rata-rata / pcs gabungan"
          value={formatRupiah(report.overallCostPerItem)}
          hint={`(Dapur ${formatRupiah(report.kitchenConsumablesCost)} + cabang) ÷ total pcs terjual.`}
          icon={<Coins className="size-4" />}
          accent="dark"
        />
        <StatCard
          label="Rata-rata / pcs cabang"
          value={formatRupiah(report.branchAvgCostPerItem)}
          hint="Rata-rata tertimbang biaya consumables cabang per pcs."
          icon={<Coins className="size-4" />}
          accent="neutral"
        />
      </div>

      <section className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Kategori pengeluaran shift terdeteksi otomatis
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Kategori yang namanya mengandung kata kunci bahan pendukung/kemasan
              ikut dihitung sebagai biaya consumables cabang.
            </p>
          </div>
          <Badge tone="outline" className="px-2 py-0.5 text-xs">
            {report.categories.length} kategori terpakai
          </Badge>
        </div>

        {report.categories.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {report.categories.map((category) => (
              <span
                key={category.categoryId}
                className="inline-flex items-center gap-1.5 rounded-full border border-line bg-[#fffaf3] px-3 py-1.5 text-xs"
              >
                <span className="font-semibold text-ink">
                  {category.categoryName}
                </span>
                <span className="text-muted-foreground">
                  {formatRupiah(category.amount)}
                </span>
              </span>
            ))}
          </div>
        ) : (
          <div className="mt-3 flex items-start gap-2 rounded-xl bg-sun-soft px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Belum ada pengeluaran shift dengan kategori yang cocok pada periode
              ini. Catat pengeluaran shift memakai kategori seperti{" "}
              <strong>Minyak Goreng</strong>, <strong>Bumbu</strong>,{" "}
              <strong>Plastik</strong>, <strong>Gas</strong>, atau{" "}
              <strong>Kemasan</strong> agar biaya consumables cabang terhitung.
            </span>
          </div>
        )}

        <p className="mt-2 text-xs text-muted-foreground">
          Kata kunci: {CONSUMABLE_EXPENSE_CATEGORY_KEYWORDS.join(", ")}.
        </p>
      </section>

      {report.aboveBenchmarkCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl bg-berry-soft px-4 py-3 text-sm text-berry">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" />
          <span>
            <strong>{report.aboveBenchmarkCount} cabang</strong> memiliki biaya
            consumables per pcs di atas 130% rata-rata. Periksa pemakaian minyak,
            bumbu, kemasan, atau kemungkinan kebocoran di cabang bertanda merah.
          </span>
        </div>
      ) : null}

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-line/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Benchmark per cabang
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Urut dari biaya per pcs tertinggi. Rata-rata keseluruhan{" "}
              {formatRupiah(report.branchAvgCostPerItem)} / pcs.
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            {report.branchRows.length} cabang aktif
          </p>
        </div>

        {report.branchRows.length > 0 ? (
          <Table className="min-w-[760px]">
            <TableHeader className="bg-[#fffaf3]">
              <TableRow className="border-line/70 hover:bg-transparent">
                <TableHead className="px-4 py-3">Cabang</TableHead>
                <TableHead className="px-3 py-3 text-right">Pcs terjual</TableHead>
                <TableHead className="px-3 py-3 text-right">
                  Biaya consumables
                </TableHead>
                <TableHead className="px-3 py-3 text-right">Biaya / pcs</TableHead>
                <TableHead className="px-3 py-3 text-right">
                  Selisih vs rata-rata
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.branchRows.map((branch) => (
                <TableRow
                  key={branch.branchId}
                  className={cn(
                    "border-line/70",
                    branch.isAboveBenchmark && "bg-berry-soft/50",
                  )}
                >
                  <TableCell className="px-4 py-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="font-semibold text-ink">
                        {branch.branchName}
                      </span>
                      <span className="flex items-center gap-1 text-xs text-muted-foreground">
                        <Building2 className="size-3" />
                        {branch.businessUnitName}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right text-muted-foreground">
                    {formatNumber(branch.itemsSold)}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right text-muted-foreground">
                    {formatRupiah(branch.shiftConsumableCost)}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right font-bold text-ink">
                    {formatRupiah(branch.costPerItem)}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right">
                    {branch.itemsSold > 0 ? (
                      <Badge
                        tone={
                          branch.isAboveBenchmark
                            ? "danger"
                            : branch.variancePct < 0
                              ? "success"
                              : "neutral"
                        }
                        className="px-1.5 py-0.5 text-xs"
                      >
                        {branch.isAboveBenchmark ? (
                          <ArrowUpRight className="size-3" />
                        ) : branch.variancePct < 0 ? (
                          <ArrowDownRight className="size-3" />
                        ) : null}
                        {varianceLabel(branch.variancePct)}
                      </Badge>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                    {branch.isAboveBenchmark ? (
                      <p className="mt-0.5 text-xs text-berry">
                        &gt; 130% rata-rata
                      </p>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Building2 className="size-5" />}
              title="Belum ada cabang"
              description="Tambahkan cabang aktif terlebih dahulu agar benchmark consumables bisa dihitung."
            />
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-line/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Rincian belanja consumables pusat
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Bahan kategori Bahan Pendukung & Kemasan dari nota belanja aktif.
            </p>
          </div>
          <p className="font-display text-base font-bold text-ink">
            {formatRupiah(report.centralConsumablesCost)}
          </p>
        </div>

        {report.centralItems.length > 0 ? (
          <Table className="min-w-[620px]">
            <TableHeader className="bg-[#fffaf3]">
              <TableRow className="border-line/70 hover:bg-transparent">
                <TableHead className="px-4 py-3">Bahan</TableHead>
                <TableHead className="px-3 py-3">Kategori</TableHead>
                <TableHead className="px-3 py-3 text-right">Jumlah pakai</TableHead>
                <TableHead className="px-3 py-3 text-right">Total belanja</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {report.centralItems.map((item) => (
                <TableRow key={item.rawMaterialId} className="border-line/70">
                  <TableCell className="px-4 py-3">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <Package className="size-3.5 text-muted-foreground" />
                      {item.rawMaterialName}
                    </span>
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    <Badge
                      tone={item.category === "PACKAGING" ? "dark" : "warning"}
                      className="px-1.5 py-0.5 text-xs"
                    >
                      {rawMaterialCategoryLabel(item.category)}
                    </Badge>
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right text-muted-foreground">
                    {formatNumber(item.usageQty)} {item.usageUnit}
                  </TableCell>
                  <TableCell className="px-3 py-3 text-right font-semibold text-ink">
                    {formatRupiah(item.totalCost)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<ShoppingBasket className="size-5" />}
              title="Belum ada belanja consumables pusat"
              description="Catat belanja bahan kategori Bahan Pendukung atau Kemasan di menu Belanja barang pada periode ini."
            />
          </div>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Pendekatan <strong>data-driven</strong>: biaya consumables mengikuti arus
          masuk aktual (belanja pusat + pengeluaran shift terkategori), lalu dibagi
          pcs terjual. Ini bukan angka HPP final, melainkan benchmark operasional
          untuk melihat cabang yang boros atau berpotensi bocor.
        </p>
      </div>
    </div>
  );
}
