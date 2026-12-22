import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Inbox,
  Search,
  X,
} from "lucide-react";
import { DataTableRow } from "@/components/data-table-row";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/field";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  pageCount,
  pageWindow,
  tableHref,
  type RawSearchParams,
  type SortDir,
  type TableState,
} from "@/lib/data-table";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

export type DataTableColumn<T> = {
  id: string;
  header: ReactNode;
  cell: (row: T, index: number) => ReactNode;
  /** Isi dengan salah satu `sortKeys` agar header kolom bisa diklik untuk mengurutkan. */
  sortKey?: string;
  /** Arah pertama saat kolom diklik. Pakai `"desc"` untuk angka/tanggal. */
  sortFirst?: SortDir;
  align?: "left" | "center" | "right";
  /** Sembunyikan kolom di layar yang lebih kecil dari breakpoint ini. */
  hideBelow?: "sm" | "md" | "lg";
  className?: string;
  headerClassName?: string;
};

export type DataTableProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[];
  /** Jumlah total baris yang cocok dengan filter (bukan hanya halaman ini). */
  total: number;
  state: TableState;
  /** Path halaman tempat tabel dirender, mis. `/admin/laporan/shift`. */
  pathname: string;
  /** `searchParams` mentah dari halaman, supaya filter lain ikut terbawa di link. */
  searchParams: RawSearchParams;
  getRowKey: (row: T) => string;
  /**
   * Seluruh baris menjadi link: kolom pertama dibungkus link dan klik di baris
   * memicu navigasi. Jangan taruh link di kolom pertama; elemen interaktif di
   * kolom lain seperti `a` atau `button` tetap bisa diklik tanpa memicu
   * navigasi baris.
   */
  getRowHref?: (row: T) => string;
  title?: ReactNode;
  description?: ReactNode;
  /** Tombol tambahan di kanan header, mis. ekspor CSV. */
  actions?: ReactNode;
  /** Tampilkan kolom pencarian (`?q=`). Query ke database tetap tanggung jawab halaman. */
  search?: { placeholder?: string } | false;
  /** Tampilkan pilihan jumlah baris per halaman. */
  showPageSize?: boolean;
  empty?: { icon?: ReactNode; title: string; description?: string };
  className?: string;
};

const alignClass = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
} as const;

const hideClass = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell",
} as const;

/**
 * Tabel data yang dirender di server. Sorting, pagination, dan pencarian
 * berjalan lewat link/form GET biasa — tidak ada state di klien.
 *
 * @example
 * // page.tsx
 * const params = await searchParams;
 * const state = parseTableParams(params, {
 *   sortKeys: ["openedAt", "totalSales"],
 *   defaultSort: { key: "openedAt", dir: "desc" },
 * });
 * const { rows, total } = await listShifts({ ...filters, ...state });
 *
 * <DataTable
 *   title="Riwayat shift"
 *   columns={[
 *     { id: "date", header: "Waktu", sortKey: "openedAt", sortFirst: "desc",
 *       cell: (s) => formatDateTime(s.openedAt) },
 *     { id: "branch", header: "Cabang", hideBelow: "sm", cell: (s) => s.branchName },
 *     { id: "sales", header: "Omzet", align: "right", sortKey: "totalSales",
 *       sortFirst: "desc", cell: (s) => formatRupiah(s.totalSales) },
 *   ]}
 *   rows={rows}
 *   total={total}
 *   state={state}
 *   pathname="/admin/laporan/shift"
 *   searchParams={params}
 *   getRowKey={(s) => s.id}
 *   getRowHref={(s) => `/shifts/${s.id}`}
 *   search={{ placeholder: "Cari staff atau cabang" }}
 * />
 */
export function DataTable<T>({
  columns,
  rows,
  total,
  state,
  pathname,
  searchParams,
  getRowKey,
  getRowHref,
  title,
  description,
  actions,
  search,
  showPageSize = false,
  empty,
  className,
}: DataTableProps<T>) {
  const { keys } = state;
  const pages = pageCount(total, state.pageSize);
  const href = (patch: Record<string, string | number | null>) =>
    tableHref(pathname, searchParams, patch);
  const pageHref = (page: number) =>
    href({ [keys.page]: page > 1 ? page : null });

  const sortHref = (column: DataTableColumn<T>) => {
    const key = column.sortKey!;
    const dir: SortDir =
      state.sort === key
        ? state.dir === "asc"
          ? "desc"
          : "asc"
        : (column.sortFirst ?? "asc");
    const isDefault =
      state.defaultSort?.key === key && state.defaultSort.dir === dir;
    return href({
      [keys.sort]: isDefault ? null : key,
      [keys.dir]: isDefault ? null : dir,
      [keys.page]: null,
    });
  };

  const hasHeader = Boolean(title || description || actions || search);
  const firstRow = total === 0 ? 0 : state.offset + 1;
  const lastRow = state.offset + rows.length;
  const outOfRange = rows.length === 0 && total > 0;

  return (
    <section className={cn("card overflow-hidden", className)}>
      {hasHeader ? (
        <div className="flex flex-col gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5">
          {title || description || actions ? (
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-56">
                {title ? (
                  <h2 className="font-display text-base font-bold text-ink">
                    {title}
                  </h2>
                ) : null}
                {description ? (
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {description}
                  </p>
                ) : null}
              </div>
              {actions ? (
                <div className="flex max-w-full flex-wrap items-center gap-2">
                  {actions}
                </div>
              ) : null}
            </div>
          ) : null}
          {search ? (
            <SearchForm
              pathname={pathname}
              searchParams={searchParams}
              state={state}
              placeholder={search.placeholder}
              clearHref={href({ [keys.q]: null, [keys.page]: null })}
            />
          ) : null}
        </div>
      ) : null}

      {rows.length > 0 ? (
        <Table>
          <TableHeader className="bg-[#fffaf3]">
            <TableRow className="border-line/70 hover:bg-transparent">
              {columns.map((column) => {
                const active = column.sortKey && state.sort === column.sortKey;
                const align = column.align ?? "left";
                return (
                  <TableHead
                    key={column.id}
                    aria-sort={
                      active
                        ? state.dir === "asc"
                          ? "ascending"
                          : "descending"
                        : undefined
                    }
                    className={cn(
                      "h-10 px-3 text-xs font-bold tracking-wide text-muted-foreground uppercase first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5",
                      alignClass[align],
                      column.hideBelow && hideClass[column.hideBelow],
                      column.headerClassName,
                    )}
                  >
                    {column.sortKey ? (
                      <Link
                        href={sortHref(column)}
                        scroll={false}
                        className={cn(
                          "inline-flex items-center gap-1 rounded transition hover:text-ink focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none",
                          align === "right" && "flex-row-reverse",
                          active && "text-ink",
                        )}
                      >
                        {column.header}
                        {active ? (
                          state.dir === "asc" ? (
                            <ArrowUp className="size-3" />
                          ) : (
                            <ArrowDown className="size-3" />
                          )
                        ) : (
                          <ChevronsUpDown className="size-3 opacity-50" />
                        )}
                      </Link>
                    ) : (
                      column.header
                    )}
                  </TableHead>
                );
              })}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row, index) => {
              const rowHref = getRowHref?.(row);
              return (
                <DataTableRow
                  key={getRowKey(row)}
                  href={rowHref}
                  className="border-line/70 hover:bg-[#fffaf3]"
                >
                  {columns.map((column, columnIndex) => {
                    const content = column.cell(row, index);
                    return (
                      <TableCell
                        key={column.id}
                        className={cn(
                          "px-3 py-3 text-sm text-ink first:pl-4 last:pr-4 sm:first:pl-5 sm:last:pr-5",
                          alignClass[column.align ?? "left"],
                          column.hideBelow && hideClass[column.hideBelow],
                          column.className,
                        )}
                      >
                        {rowHref && columnIndex === 0 ? (
                          <Link
                            href={rowHref}
                            className="block focus-visible:rounded focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none"
                          >
                            {content}
                          </Link>
                        ) : (
                          content
                        )}
                      </TableCell>
                    );
                  })}
                </DataTableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        <div className="p-4">
          {outOfRange ? (
            <EmptyState
              icon={<Inbox className="size-5" />}
              title="Halaman tidak ditemukan"
              description={`Data hanya sampai halaman ${pages}.`}
              action={
                <Link
                  href={pageHref(1)}
                  className={buttonClass({ variant: "secondary", size: "sm" })}
                >
                  Ke halaman pertama
                </Link>
              }
              className="py-8"
            />
          ) : (
            <EmptyState
              icon={empty?.icon ?? <Inbox className="size-5" />}
              title={
                state.q
                  ? `Tidak ada hasil untuk “${state.q}”`
                  : (empty?.title ?? "Belum ada data")
              }
              description={
                state.q
                  ? "Coba kata kunci lain atau hapus pencarian."
                  : empty?.description
              }
              className="py-8"
            />
          )}
        </div>
      )}

      {total > 0 ? (
        <div className="flex flex-col gap-3 border-t border-line/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
            <span>
              {rows.length > 0
                ? `${formatNumber(firstRow)}–${formatNumber(lastRow)} dari ${formatNumber(total)}`
                : `${formatNumber(total)} data`}
            </span>
            {showPageSize ? (
              <span className="flex items-center gap-1">
                Baris:
                {state.pageSizes.map((size) => (
                  <Link
                    key={size}
                    href={href({
                      [keys.size]: size === state.defaultPageSize ? null : size,
                      [keys.page]: null,
                    })}
                    scroll={false}
                    aria-current={size === state.pageSize ? "true" : undefined}
                    className={cn(
                      "inline-flex min-h-9 items-center rounded-md px-2.5 py-1 transition hover:text-ink",
                      size === state.pageSize &&
                        "bg-[#f8f1e8] font-semibold text-ink",
                    )}
                  >
                    {size}
                  </Link>
                ))}
              </span>
            ) : null}
          </div>

          {pages > 1 ? (
            <nav aria-label="Halaman" className="flex items-center gap-1">
              <PageLink
                href={pageHref(state.page - 1)}
                disabled={state.page <= 1}
                label="Halaman sebelumnya"
              >
                <ChevronLeft className="size-4" />
              </PageLink>
              {pageWindow(Math.min(state.page, pages), pages).map((page, i) =>
                page === "…" ? (
                  <span
                    key={`gap-${i}`}
                    className="grid size-8 place-items-center text-xs text-muted-foreground"
                  >
                    …
                  </span>
                ) : (
                  <PageLink
                    key={page}
                    href={pageHref(page)}
                    active={page === state.page}
                    label={`Halaman ${page}`}
                  >
                    {page}
                  </PageLink>
                ),
              )}
              <PageLink
                href={pageHref(state.page + 1)}
                disabled={state.page >= pages}
                label="Halaman berikutnya"
              >
                <ChevronRight className="size-4" />
              </PageLink>
            </nav>
          ) : null}
        </div>
      ) : null}
    </section>
  );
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

function SearchForm({
  pathname,
  searchParams,
  state,
  placeholder,
  clearHref,
}: {
  pathname: string;
  searchParams: RawSearchParams;
  state: TableState;
  placeholder?: string;
  clearHref: string;
}) {
  const { keys } = state;
  const hidden = Object.entries(searchParams).flatMap(([key, value]) =>
    key === keys.q || key === keys.page || value === undefined
      ? []
      : (Array.isArray(value) ? value : [value]).map((item) => [key, item]),
  );

  return (
    <form action={pathname} method="get" role="search" className="flex gap-2">
      {hidden.map(([key, value], index) => (
        <input key={`${key}-${index}`} type="hidden" name={key} value={value} />
      ))}
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          name={keys.q}
          defaultValue={state.q}
          placeholder={placeholder ?? "Cari…"}
          aria-label={placeholder ?? "Cari"}
          maxLength={100}
          className="min-h-11 pl-9 text-base sm:min-h-10 sm:text-sm"
        />
      </div>
      <button
        type="submit"
        className={buttonClass({ variant: "secondary", size: "md", className: "px-4" })}
      >
        Cari
      </button>
      {state.q ? (
        <Link
          href={clearHref}
          aria-label="Hapus pencarian"
          className={buttonClass({ variant: "ghost", size: "icon-sm", className: "size-11 sm:size-10" })}
        >
          <X className="size-4" />
        </Link>
      ) : null}
    </form>
  );
}
