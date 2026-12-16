import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Filter,
  History,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import {
  AUDIT_ACTION_LABELS,
  AUDIT_ENTITY_LABELS,
  AUDIT_PAGE_SIZES,
  DEFAULT_AUDIT_PAGE_SIZE,
  SYSTEM_ACTOR_FILTER,
  parseAuditFilters,
} from "@/lib/audit-filters";
import { requirePermission } from "@/lib/auth";
import {
  pageCount,
  pageWindow,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { formatDateTime, formatNumber, formatRupiah } from "@/lib/format";
import {
  PERMISSION_META,
  ROLE_LABELS,
  type Permission,
  type Role,
} from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { countAuditLogs, listAuditActors, listAuditLogs } from "@/queries";

export const metadata: Metadata = {
  title: "Audit log",
};

const PATHNAME = "/admin/audit";

function entityHref(entityType: string, entityId: string) {
  if (entityType === "SHIFT") return `/shifts/${entityId}`;
  if (entityType === "TRANSACTION") {
    return `/admin/laporan/transaksi/${entityId}`;
  }
  if (entityType === "STAFF") return "/admin/staff";
  if (entityType === "PRODUCT") return "/admin/produk";
  if (entityType === "BRANCH") return "/admin/cabang";
  if (entityType === "BUSINESS_UNIT") return "/admin/unit-usaha";
  if (entityType === "EXPENSE_CATEGORY") return "/admin/kategori-pengeluaran";
  if (entityType === "PAYMENT_METHOD") return "/admin/metode-pembayaran";
  if (entityType === "FINANCE_ENTRY") return "/admin/keuangan/buku-kas";
  if (entityType === "ROLE_PERMISSION") return "/admin/role";
  if (entityType === "STOCK_ALLOCATION") return "/admin/alokasi-stok";
  if (entityType === "RESTOCK_REQUEST") return "/admin/alokasi-stok";
  if (entityType === "MASTER_REQUEST") return "/admin/persetujuan/master";
  if (entityType === "MATERIAL_UNIT") return "/admin/produksi/bahan-baku";
  if (entityType === "RAW_MATERIAL") return "/admin/produksi/bahan-baku";
  if (entityType === "RAW_MATERIAL_PURCHASE") {
    return "/admin/produksi/pembelian";
  }
  if (entityType === "PRODUCT_RECIPE") return "/admin/produksi/resep";
  if (entityType === "PRODUCTION_BATCH") return "/produksi";
  return null;
}

const FIELD_LABELS: Record<string, string> = {
  status: "Status shift",
  settlementStatus: "Status setoran",
  closedAt: "Waktu tutup",
  closingCash: "Kas dihitung",
  expectedCash: "Kas seharusnya",
  cashDifference: "Selisih kas",
  actualSettlement: "Setoran aktual",
  settledAt: "Waktu verifikasi",
  settlementNote: "Catatan setoran",
  voidedAt: "Waktu dibatalkan",
  restoredItems: "Item stok dikembalikan",
  qrisStatus: "Status QRIS",
  qrisReference: "Referensi QRIS",
  qrisReviewedAt: "Waktu rekonsiliasi",
  qrisReviewNote: "Catatan QRIS",
  qrisReopenedAt: "Waktu QRIS dibuka",
  qrisReopenCount: "Jumlah reopen QRIS",
  reviewReopenedAt: "Waktu pengeluaran dibuka",
  reviewReopenCount: "Jumlah reopen pengeluaran",
  cancelReason: "Alasan pembatalan",
  cancelledAt: "Waktu dibatalkan",
  settlementReopenedAt: "Waktu setoran dibuka",
  settlementReopenCount: "Jumlah reopen setoran",
  reopenedAt: "Waktu shift dibuka",
  reopenCount: "Jumlah reopen shift",
  forceClosedAt: "Waktu tutup paksa",
  forceCloseReason: "Alasan tutup paksa",
  reason: "Alasan",
  name: "Nama",
  code: "Kode",
  businessUnitId: "Unit usaha",
  businessUnitName: "Nama unit usaha",
  username: "Username",
  email: "Email",
  phone: "No. HP",
  isActive: "Status aktif",
  category: "Kategori",
  sellPrice: "Harga jual",
  hpp: "HPP",
  entryDate: "Tanggal transaksi",
  paymentMethod: "Metode bayar",
  paymentMethodName: "Nama metode bayar",
  splitCashAmount: "Bagian tunai (bayar campur)",
  paymentFeeAmount: "Biaya admin",
  description: "Keterangan",
  note: "Catatan",
  voidReason: "Alasan pembatalan",
  address: "Alamat",
  maxAmount: "Batas nominal",
  sortOrder: "Urutan",
  sessionVersion: "Versi sesi",
  passwordChanged: "Password diubah",
  role: "Role",
  permissions: "Hak akses",
  restockedQty: "Qty restock",
  wasteQty: "Waste",
  physicalStock: "Retur fisik",
  discrepancyNote: "Catatan selisih",
  handleNote: "Catatan admin",
  allocationId: "Alokasi",
  type: "Tipe",
  createdEntityId: "ID master dibuat",
  purchaseUnit: "Satuan beli",
  usageUnit: "Satuan pakai",
  conversionFactor: "Rasio konversi",
  stockQty: "Stok gudang",
  kitchenStockQty: "Stok dapur",
  location: "Tempat stok",
  requestedQty: "Qty diminta",
  sentQty: "Qty dikirim",
  receivedQty: "Qty diterima",
  finalQty: "Qty akhir",
  neededDate: "Untuk tanggal",
  previousStockQty: "Stok sebelum",
  newStockQty: "Stok fisik baru",
  minStockQty: "Stok minimum",
  avgUnitCostCents: "Biaya rata-rata (sen)",
  supplierName: "Supplier",
  totalAmount: "Total belanja",
  receiptPhotoKey: "Foto nota",
  financeEntryId: "Catatan kas",
  purchaseQty: "Qty beli",
  usageQty: "Qty pakai",
  totalCost: "Total biaya",
  unitCostCents: "Biaya satuan (sen)",
  productId: "Produk",
  batchCode: "Kode batch",
  productionDate: "Tanggal produksi",
  qtyProduced: "Qty jadi",
  qtyRejected: "Qty reject",
  qtyRemaining: "Sisa batch",
  totalMaterialCost: "Total biaya bahan",
  unitHpp: "HPP per unit",
  batchYield: "Hasil per batch",
  qtyRequired: "Kebutuhan bahan",
  qtyUsed: "Pemakaian bahan",
  qtyDelta: "Perubahan stok",
  balanceAfter: "Saldo stok",
  referenceType: "Jenis referensi",
  referenceId: "ID referensi",
};

/** Field nominal ditampilkan sebagai rupiah agar diff audit mudah dibaca. */
const MONEY_FIELDS = new Set([
  "openingCash",
  "closingCash",
  "expectedCash",
  "cashDifference",
  "actualSettlement",
  "sellPrice",
  "hpp",
  "maxAmount",
  "amount",
  "total",
  "cashReceived",
  "changeAmount",
  "splitCashAmount",
  "paymentFeeAmount",
  "unitPrice",
  "subtotal",
  "totalAmount",
  "totalCost",
  "totalMaterialCost",
  "unitHpp",
]);

function formatValue(field: string, value: unknown) {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "ya" : "tidak";
  if (Array.isArray(value)) {
    if (value.length === 0) return "—";
    return value
      .map((item) =>
        typeof item === "string" && item in PERMISSION_META
          ? PERMISSION_META[item as Permission].label
          : String(item),
      )
      .join(", ");
  }
  if (typeof value === "object") return "data tersimpan";
  if (field === "role" && typeof value === "string" && value in ROLE_LABELS) {
    return ROLE_LABELS[value as Role];
  }
  if (MONEY_FIELDS.has(field) && typeof value === "number") {
    return formatRupiah(value);
  }
  return String(value);
}

function changedFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  return [...keys].filter((key) => {
    if (
      key === "stock" ||
      key === "totals" ||
      key === "items" ||
      key === "physicalStockCleared" ||
      key === "reopenedById" ||
      key === "settledById" ||
      key === "settlementReopenedById" ||
      key === "voidedById" ||
      key === "qrisReviewedById" ||
      key === "qrisReopenedById" ||
      key === "reviewedById" ||
      key === "reviewReopenedById" ||
      key === "cancelledById" ||
      key === "forceClosedById" ||
      key === "reason"
    ) {
      return false;
    }
    return JSON.stringify(before[key]) !== JSON.stringify(after[key]);
  });
}

function PageLink({
  href,
  label,
  active = false,
  disabled = false,
  children,
}: {
  href: string;
  label: string;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  const className = cn(
    buttonClass({
      variant: active ? "secondary" : "ghost",
      size: "icon-xs",
    }),
    "size-9 text-xs",
    active && "text-ink",
  );
  if (disabled) {
    return (
      <span aria-disabled="true" className={cn(className, "opacity-40")}>
        {children}
      </span>
    );
  }
  return (
    <Link
      href={href}
      scroll={false}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={className}
    >
      {children}
    </Link>
  );
}

export default async function AuditLogPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("audit:view");
  const params = await searchParams;
  const filters = parseAuditFilters(params);

  const [{ rows, total }, actors, grandTotal] = await Promise.all([
    listAuditLogs({
      fromKey: filters.fromKey,
      toKey: filters.toKey,
      action: filters.action,
      entityType: filters.entityType,
      actorId: filters.actorId,
      q: filters.q || undefined,
      pageSize: filters.pageSize,
      offset: filters.offset,
    }),
    listAuditActors(),
    filters.hasActiveFilters ? countAuditLogs() : Promise.resolve(null),
  ]);

  const totalPages = pageCount(total, filters.pageSize);
  const start = rows.length > 0 ? filters.offset + 1 : 0;
  const end = rows.length > 0 ? filters.offset + rows.length : 0;
  const resetHref =
    filters.pageSize !== DEFAULT_AUDIT_PAGE_SIZE
      ? `${PATHNAME}?size=${filters.pageSize}`
      : PATHNAME;
  const pageHref = (page: number) =>
    tableHref(PATHNAME, params, { page: page <= 1 ? null : page });

  const actionOptions = Object.entries(AUDIT_ACTION_LABELS).sort((a, b) =>
    a[1].localeCompare(b[1], "id"),
  );
  const entityOptions = Object.entries(AUDIT_ENTITY_LABELS).sort((a, b) =>
    a[1].localeCompare(b[1], "id"),
  );

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Sistem"
        title="Audit log"
        description="Jejak aksi sensitif: siapa yang melakukan, kapan, alasannya, dan nilai sebelum/sesudah. Data tidak bisa diubah dari halaman ini."
        actions={
          <Badge tone="neutral" className="px-2.5 py-1 text-xs">
            <ShieldCheck className="size-3.5" />
            {grandTotal !== null
              ? `${formatNumber(total)} dari ${formatNumber(grandTotal)} aktivitas`
              : `${formatNumber(total)} aktivitas`}
          </Badge>
        }
      />

      <section className="card p-3.5 sm:p-4">
        <details open={filters.hasActiveFilters} className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-0.5 sm:hidden [&::-webkit-details-marker]:hidden">
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <SlidersHorizontal className="size-4" />
                Filter audit log
                {filters.activeFilterCount > 0 ? (
                  <Badge tone="brand" className="px-1.5 py-0.5 text-[11px]">
                    {filters.activeFilterCount} aktif
                  </Badge>
                ) : null}
              </span>
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                Cari kata kunci, aksi, entitas, pelaku, atau rentang tanggal
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
          </summary>

          <form
            method="get"
            action={PATHNAME}
            className="mt-3 hidden space-y-3 group-open:block sm:mt-0 sm:block"
          >
            {filters.pageSize !== DEFAULT_AUDIT_PAGE_SIZE ? (
              <input type="hidden" name="size" value={filters.pageSize} />
            ) : null}

            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="audit-q"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Pencarian
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    id="audit-q"
                    name="q"
                    type="search"
                    defaultValue={filters.q}
                    maxLength={100}
                    placeholder="Cari alasan, ID entitas, atau pelaku..."
                    className="input-base rounded-lg pl-9"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="audit-entity"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Entitas
                </label>
                <select
                  id="audit-entity"
                  name="entityType"
                  defaultValue={filters.entityType ?? ""}
                  className="input-base rounded-lg"
                >
                  <option value="">Semua entitas</option>
                  {entityOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="audit-actor"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Pelaku
                </label>
                <select
                  id="audit-actor"
                  name="actorId"
                  defaultValue={filters.actorId ?? ""}
                  className="input-base rounded-lg"
                >
                  <option value="">Semua pelaku</option>
                  <option value={SYSTEM_ACTOR_FILTER}>Sistem</option>
                  {actors.map((actor) => (
                    <option key={actor.id} value={actor.id}>
                      {actor.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="audit-action"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Aksi
                </label>
                <select
                  id="audit-action"
                  name="action"
                  defaultValue={filters.action ?? ""}
                  className="input-base rounded-lg"
                >
                  <option value="">Semua aksi</option>
                  {actionOptions.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="audit-from"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Dari tanggal
                </label>
                <input
                  id="audit-from"
                  name="from"
                  type="date"
                  defaultValue={filters.fromKey ?? ""}
                  className="input-base rounded-lg"
                />
              </div>

              <div>
                <label
                  htmlFor="audit-to"
                  className="mb-1 block text-xs font-semibold text-muted-foreground"
                >
                  Sampai tanggal
                </label>
                <input
                  id="audit-to"
                  name="to"
                  type="date"
                  defaultValue={filters.toKey ?? ""}
                  className="input-base rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              {filters.hasActiveFilters ? (
                <Link
                  href={resetHref}
                  className={buttonClass({
                    variant: "ghost",
                    size: "sm",
                    className: "gap-1.5",
                  })}
                >
                  <RotateCcw className="size-3.5" />
                  Reset filter
                </Link>
              ) : null}
              <button
                type="submit"
                className={buttonClass({
                  variant: "primary",
                  size: "sm",
                  className: "gap-1.5 px-4",
                })}
              >
                <Filter className="size-3.5" />
                Terapkan
              </button>
            </div>
          </form>
        </details>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div className="flex items-center gap-2">
            <History className="size-4 text-brand" />
            <h2 className="font-display text-base font-bold text-ink">
              {rows.length > 0
                ? `Menampilkan ${formatNumber(start)}–${formatNumber(end)} dari ${formatNumber(total)} aktivitas`
                : "0 aktivitas"}
            </h2>
          </div>
          {filters.hasActiveFilters ? (
            <Badge tone="brand" className="px-2 py-0.5 text-xs">
              {filters.activeFilterCount} filter aktif
            </Badge>
          ) : null}
        </div>

        {rows.length === 0 ? (
          <div className="p-4 sm:p-5">
            {filters.hasActiveFilters ? (
              <EmptyState
                icon={<History className="size-5" />}
                title="Tidak ada aktivitas yang cocok"
                description="Coba ubah kata kunci pencarian, rentang tanggal, atau kriteria filter lainnya."
                action={
                  <Link
                    href={resetHref}
                    className={buttonClass({
                      variant: "secondary",
                      size: "sm",
                    })}
                  >
                    Reset filter
                  </Link>
                }
              />
            ) : (
              <EmptyState
                icon={<History className="size-5" />}
                title="Belum ada aktivitas"
                description="Audit log terisi saat admin mengubah data master/akun atau melakukan reversal seperti membuka kembali shift."
              />
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {rows.map((row) => {
              const fields = changedFields(row.before, row.after);
              const href = entityHref(row.entityType, row.entityId);
              return (
                <li key={row.id} className="px-4 py-4 sm:px-5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-1.5 text-sm font-bold text-ink">
                        {AUDIT_ACTION_LABELS[row.action] ?? row.action}
                        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                          {AUDIT_ENTITY_LABELS[row.entityType] ??
                            row.entityType}
                        </Badge>
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDateTime(row.createdAt)} ·{" "}
                        {row.actorName ?? "Sistem"} ·{" "}
                        {href ? (
                          <Link
                            href={href}
                            className="font-semibold hover:text-brand hover:underline"
                          >
                            {row.entityId.slice(0, 8)}
                          </Link>
                        ) : (
                          <span className="font-semibold">
                            {row.entityId.slice(0, 8)}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <p className="mt-2 rounded-xl bg-[#f8f1e8] px-3 py-2 text-sm leading-relaxed text-[#6f5b4c]">
                    <span className="font-semibold text-ink">Alasan:</span>{" "}
                    {row.reason}
                  </p>

                  {fields.length > 0 ? (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {fields.slice(0, 6).map((field) => (
                        <span
                          key={field}
                          className="rounded-lg border border-line/80 bg-white px-2 py-1 text-xs text-muted-foreground"
                        >
                          <span className="font-semibold text-ink">
                            {FIELD_LABELS[field] ?? field}
                          </span>
                          : {formatValue(field, row.before[field])} →{" "}
                          {formatValue(field, row.after[field])}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {total > 0 ? (
          <div className="flex flex-col gap-3 border-t border-line/80 px-4 py-3 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                {rows.length > 0
                  ? `Menampilkan ${formatNumber(start)}–${formatNumber(end)} dari ${formatNumber(total)}`
                  : `Halaman ${filters.page} dari ${totalPages}`}
              </span>
              <span className="flex items-center gap-1">
                <span>Per halaman:</span>
                {AUDIT_PAGE_SIZES.map((size) => (
                  <Link
                    key={size}
                    href={tableHref(PATHNAME, params, {
                      size: size === DEFAULT_AUDIT_PAGE_SIZE ? null : size,
                      page: null,
                    })}
                    scroll={false}
                    aria-current={size === filters.pageSize ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-md px-2.5 py-1 transition hover:text-ink",
                      size === filters.pageSize &&
                        "bg-[#f8f1e8] font-semibold text-ink",
                    )}
                  >
                    {size}
                  </Link>
                ))}
              </span>
            </div>

            {totalPages > 1 ? (
              <nav aria-label="Halaman" className="flex items-center gap-1">
                <PageLink
                  href={pageHref(filters.page - 1)}
                  disabled={filters.page <= 1}
                  label="Halaman sebelumnya"
                >
                  <ChevronLeft className="size-4" />
                </PageLink>
                {pageWindow(Math.min(filters.page, totalPages), totalPages).map(
                  (page, index) =>
                    page === "…" ? (
                      <span
                        key={`gap-${index}`}
                        className="grid size-8 place-items-center text-xs text-muted-foreground"
                      >
                        …
                      </span>
                    ) : (
                      <PageLink
                        key={page}
                        href={pageHref(page)}
                        active={page === filters.page}
                        label={`Halaman ${page}`}
                      >
                        {page}
                      </PageLink>
                    ),
                )}
                <PageLink
                  href={pageHref(filters.page + 1)}
                  disabled={filters.page >= totalPages}
                  label="Halaman berikutnya"
                >
                  <ChevronRight className="size-4" />
                </PageLink>
              </nav>
            ) : null}
          </div>
        ) : null}
      </section>
    </div>
  );
}
