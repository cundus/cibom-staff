import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Boxes,
  ClipboardList,
  History,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page-header";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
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
  pageWindow,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import {
  formatDateTime,
  formatNumber,
  jakartaDateKey,
} from "@/lib/format";
import {
  formatPackQty,
  formatUnitCostCents,
  MOVEMENT_TYPE_LABELS,
  movementTypeLabel,
  RAW_MATERIAL_MOVEMENT_TYPES,
  STOCK_LOCATIONS,
  STOCK_LOCATION_LABELS,
  type RawMaterialMovementType,
} from "@/lib/inventory";
import { hasPermission } from "@/lib/permissions";
import { addDays, parseReportFilters } from "@/lib/report-filters";
import { isUuid } from "@/lib/validation";
import { listRawMaterialMovements } from "@/queries/inventory-reports";
import { getCachedBusinessUnits } from "@/queries/master-cache";
import { listRawMaterials } from "@/queries/raw-materials";

export const metadata: Metadata = {
  title: "Kartu stok bahan",
};

const PATHNAME = "/admin/produksi/kartu-stok";

const REFERENCE_TYPE_LABELS: Record<string, string> = {
  PURCHASE: "Belanja",
  PRODUCTION_BATCH: "Produksi",
  MANUAL_ADJUSTMENT: "Opname",
  KITCHEN_REQUEST: "Permintaan dapur",
  OUTLET_REQUEST: "Permintaan gerobak",
};

const MOVEMENT_TONE: Record<
  RawMaterialMovementType,
  "success" | "danger" | "warning" | "neutral"
> = {
  PURCHASE: "success",
  PURCHASE_VOID: "danger",
  PRODUCTION_USE: "warning",
  PRODUCTION_VOID: "success",
  ADJUSTMENT: "neutral",
  TRANSFER: "neutral",
  TRANSFER_VOID: "danger",
  OUTLET_SEND: "warning",
  OUTLET_VOID: "danger",
};

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function RawMaterialStockCardPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("inventory:view");
  const canViewCosts = hasPermission(
    user.role,
    "product_hpp:view",
    user.permissions,
  );

  const params = await searchParams;
  const today = jakartaDateKey();
  const defaultFrom = addDays(today, -29);

  const { filters } = parseReportFilters({
    from: firstValue(params.from) ?? defaultFrom,
    to: firstValue(params.to) ?? today,
    businessUnitId: firstValue(params.businessUnitId),
  });

  const rawType = firstValue(params.type);
  const type = RAW_MATERIAL_MOVEMENT_TYPES.find((item) => item === rawType);
  const rawLocation = firstValue(params.location);
  const location = STOCK_LOCATIONS.find((item) => item === rawLocation);
  const rawMaterialIdParam = firstValue(params.rawMaterialId);
  const rawMaterialId = isUuid(rawMaterialIdParam)
    ? rawMaterialIdParam
    : undefined;

  const state = parseTableParams(params, {
    sortKeys: ["createdAt"] as const,
    defaultSort: { key: "createdAt", dir: "desc" },
    pageSizes: [25, 50, 100],
    defaultPageSize: 50,
  });

  const [movements, rawMaterials, businessUnits] = await Promise.all([
    listRawMaterialMovements({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      rawMaterialId,
      businessUnitId: filters.businessUnitId,
      type,
      location,
      page: state.page,
      pageSize: state.pageSize,
      includeCosts: canViewCosts,
    }),
    listRawMaterials(),
    getCachedBusinessUnits(),
  ]);

  const pageHref = (page: number) =>
    tableHref(PATHNAME, params, {
      [state.keys.page]: page > 1 ? page : null,
    });
  const firstRow = movements.total === 0 ? 0 : state.offset + 1;
  const lastRow = state.offset + movements.rows.length;
  const resetHref = PATHNAME;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Gudang"
        title="Kartu stok bahan"
        description="Riwayat seluruh pergerakan stok bahan baku — belanja masuk, kiriman ke dapur dan gerobak, pemakaian produksi, pembatalan, dan stock opname — beserta saldo di tempatnya setelah tiap mutasi."
      />

      <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-3">
        <StatCard
          label="Total mutasi"
          value={`${formatNumber(movements.summary.totalCount)} mutasi`}
          hint="Sesuai periode, bahan, unit, dan tipe yang dipilih."
          icon={<History className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Total masuk"
          value={formatNumber(movements.summary.totalIn)}
          hint="Akumulasi kuantitas masuk dalam satuan pakai masing-masing bahan."
          icon={<ArrowDownLeft className="size-4" />}
          accent="leaf"
        />
        <StatCard
          label="Total keluar"
          value={formatNumber(movements.summary.totalOut)}
          hint="Akumulasi pemakaian dalam satuan pakai masing-masing bahan."
          icon={<ArrowUpRight className="size-4" />}
          accent="sun"
        />
      </div>

      <section className="card p-3.5 sm:p-4">
        <form
          method="get"
          action={PATHNAME}
          className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6"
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
              htmlFor="rawMaterialId"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Bahan baku
            </label>
            <Select
              id="rawMaterialId"
              name="rawMaterialId"
              defaultValue={rawMaterialId ?? ""}
              className="min-h-10 rounded-lg text-xs"
            >
              <option value="">Semua bahan</option>
              {rawMaterials.map((material) => (
                <option key={material.id} value={material.id}>
                  {material.name}
                  {material.isActive ? "" : " (nonaktif)"}
                </option>
              ))}
            </Select>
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
          <div>
            <label
              htmlFor="type"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Tipe mutasi
            </label>
            <Select
              id="type"
              name="type"
              defaultValue={type ?? ""}
              className="min-h-10 rounded-lg text-xs"
            >
              <option value="">Semua tipe</option>
              {RAW_MATERIAL_MOVEMENT_TYPES.map((movementType) => (
                <option key={movementType} value={movementType}>
                  {MOVEMENT_TYPE_LABELS[movementType]}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label
              htmlFor="location"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Tempat
            </label>
            <Select
              id="location"
              name="location"
              defaultValue={location ?? ""}
              className="min-h-10 rounded-lg text-xs"
            >
              <option value="">Gudang dan dapur</option>
              {STOCK_LOCATIONS.map((item) => (
                <option key={item} value={item}>
                  {STOCK_LOCATION_LABELS[item]}
                </option>
              ))}
            </Select>
          </div>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-6">
            <button
              type="submit"
              className={buttonClass({ size: "md", className: "px-4" })}
            >
              <SlidersHorizontal className="size-4" />
              Terapkan filter
            </button>
            <Link
              href={resetHref}
              className={buttonClass({ variant: "ghost", size: "md" })}
            >
              Reset
            </Link>
          </div>
        </form>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-line/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Riwayat pergerakan stok
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {movements.total > 0
                ? `Menampilkan ${formatNumber(firstRow)}–${formatNumber(lastRow)} dari ${formatNumber(movements.total)} mutasi`
                : "Tidak ada mutasi pada filter ini"}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            Halaman {movements.page} / {movements.pageCount}
          </p>
        </div>

        {movements.rows.length > 0 ? (
          <>
            <Table className="min-w-[860px]">
              <TableHeader className="bg-[#fffaf3]">
                <TableRow className="border-line/70 hover:bg-transparent">
                  <TableHead className="px-4 py-3">Waktu</TableHead>
                  <TableHead className="px-3 py-3">Bahan</TableHead>
                  <TableHead className="hidden px-3 py-3 md:table-cell">
                    Unit usaha
                  </TableHead>
                  <TableHead className="px-3 py-3">Tempat</TableHead>
                  <TableHead className="px-3 py-3">Tipe</TableHead>
                  <TableHead className="px-3 py-3 text-right">Masuk / keluar</TableHead>
                  <TableHead className="px-3 py-3 text-right">Saldo</TableHead>
                  {canViewCosts ? (
                    <TableHead className="hidden px-3 py-3 text-right lg:table-cell">
                      Harga satuan
                    </TableHead>
                  ) : null}
                  <TableHead className="hidden px-3 py-3 lg:table-cell">
                    Referensi
                  </TableHead>
                  <TableHead className="hidden px-3 py-3 lg:table-cell">
                    Catatan
                  </TableHead>
                  <TableHead className="hidden px-3 py-3 md:table-cell">
                    Petugas
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {movements.rows.map((movement) => {
                  const positive = movement.qtyDelta > 0;
                  return (
                    <TableRow key={movement.id} className="border-line/70">
                      <TableCell className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateTime(movement.createdAt)}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-[#f5ede4] text-[#755f4f]">
                            <Boxes className="size-3.5" />
                          </span>
                          <span className="font-semibold text-ink">
                            {movement.rawMaterialName}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden px-3 py-3 text-xs text-muted-foreground md:table-cell">
                        {movement.businessUnitName ?? "Umum / semua usaha"}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-xs text-muted-foreground">
                        {STOCK_LOCATION_LABELS[movement.location]}
                      </TableCell>
                      <TableCell className="px-3 py-3">
                        <Badge
                          tone={MOVEMENT_TONE[movement.type]}
                          className="px-1.5 py-0.5 text-xs"
                        >
                          {movementTypeLabel(movement.type)}
                        </Badge>
                      </TableCell>
                      <TableCell
                        className={`px-3 py-3 text-right font-bold ${
                          positive ? "text-leaf" : "text-berry"
                        }`}
                      >
                        {positive ? "+" : ""}
                        {formatPackQty(movement.qtyDelta, movement)}
                        {movement.conversionFactor > 1 ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {formatNumber(movement.qtyDelta)} {movement.usageUnit}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="px-3 py-3 text-right font-semibold text-ink">
                        {formatPackQty(movement.balanceAfter, movement)}
                        {movement.conversionFactor > 1 ? (
                          <span className="block text-xs font-normal text-muted-foreground">
                            {formatNumber(movement.balanceAfter)}{" "}
                            {movement.usageUnit}
                          </span>
                        ) : null}
                      </TableCell>
                      {canViewCosts ? (
                        <TableCell className="hidden px-3 py-3 text-right text-xs text-muted-foreground lg:table-cell">
                          {formatUnitCostCents(movement.unitCostCents)} /{" "}
                          {movement.usageUnit}
                        </TableCell>
                      ) : null}
                      <TableCell className="hidden px-3 py-3 text-xs text-muted-foreground lg:table-cell">
                        {movement.referenceType
                          ? (REFERENCE_TYPE_LABELS[movement.referenceType] ??
                            movement.referenceType)
                          : "—"}
                      </TableCell>
                      <TableCell className="hidden max-w-[240px] truncate px-3 py-3 text-xs text-muted-foreground lg:table-cell">
                        {movement.note ?? "—"}
                      </TableCell>
                      <TableCell className="hidden px-3 py-3 text-xs text-muted-foreground md:table-cell">
                        {movement.createdByName ?? "Sistem"}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            {movements.pageCount > 1 ? (
              <div className="flex flex-col gap-3 border-t border-line/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <p className="text-xs text-muted-foreground">
                  Halaman {movements.page} dari {movements.pageCount}
                </p>
                <Pagination className="mx-0 w-auto justify-start sm:justify-end">
                  <PaginationContent className="flex-wrap">
                    {movements.page > 1 ? (
                      <PaginationItem>
                        <PaginationPrevious
                          href={pageHref(movements.page - 1)}
                          text="Sebelumnya"
                        />
                      </PaginationItem>
                    ) : null}
                    {pageWindow(movements.page, movements.pageCount).map(
                      (page, index) =>
                        page === "…" ? (
                          <PaginationItem key={`gap-${index}`}>
                            <PaginationEllipsis />
                          </PaginationItem>
                        ) : (
                          <PaginationItem key={page}>
                            <PaginationLink
                              href={pageHref(page)}
                              isActive={page === movements.page}
                            >
                              {page}
                            </PaginationLink>
                          </PaginationItem>
                        ),
                    )}
                    {movements.page < movements.pageCount ? (
                      <PaginationItem>
                        <PaginationNext
                          href={pageHref(movements.page + 1)}
                          text="Berikutnya"
                        />
                      </PaginationItem>
                    ) : null}
                  </PaginationContent>
                </Pagination>
              </div>
            ) : null}
          </>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<ClipboardList className="size-5" />}
              title="Belum ada mutasi stok"
              description="Mutasi muncul otomatis saat belanja bahan, pemakaian produksi, pembatalan, atau stock opname dicatat pada periode ini."
            />
          </div>
        )}
      </section>

      {!canViewCosts ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
          <Boxes className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            Kolom harga satuan disembunyikan karena akun Anda tidak memiliki izin
            <strong> Lihat HPP</strong>. Nilai stok dan biaya tetap tercatat untuk
            laporan keuangan.
          </p>
        </div>
      ) : null}
    </div>
  );
}
