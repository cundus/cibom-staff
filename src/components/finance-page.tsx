import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowDownToLine, CalendarRange, ChevronDown, Filter, SlidersHorizontal } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { navGroups } from "@/lib/navigation";
import { addDays } from "@/lib/report-filters";
import type { FinanceFilters } from "@/queries/finance";
import { cn } from "@/lib/utils";

const financeNav =
  navGroups
    .flatMap((group) => group.items)
    .find((item) => item.href === "/admin/keuangan")?.children ?? [];

type BranchOption = { id: string; name: string };

function queryString(
  filters: FinanceFilters,
  from = filters.fromKey,
  to = filters.toKey,
  extras: Record<string, string | undefined> = {},
) {
  const params = new URLSearchParams({ from, to });
  if (filters.branchId) params.set("branchId", filters.branchId);
  for (const [key, value] of Object.entries(extras)) {
    if (value) params.set(key, value);
  }
  return params.toString();
}

/** Tab/pill navigasi antar sub-halaman keuangan di layar kecil. */
export function FinanceMobileNav({
  pathname,
  query,
}: {
  pathname: string;
  query: string;
}) {
  return (
    <nav
      aria-label="Bagian keuangan"
      className="sticky top-[62px] z-20 -mx-4 -mt-5 border-b border-line/70 bg-canvas/92 py-2 backdrop-blur-md sm:-mx-6 lg:hidden"
    >
      <div className="flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
        {financeNav.map((item) => {
          const active = item.match
            ? item.match(pathname)
            : pathname === item.href;
          return (
            <Link
              key={item.href}
              href={query ? `${item.href}?${query}` : item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-2 text-xs font-semibold transition",
                active
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:text-ink",
              )}
            >
              <item.icon className="size-3.5" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

/** Filter periode & cabang ringan untuk semua halaman keuangan. */
export function FinanceFilterBar({
  pathname,
  filters,
  today,
  branchOptions,
  extraParams,
}: {
  pathname: string;
  filters: FinanceFilters;
  today: string;
  branchOptions: BranchOption[];
  /** Parameter halaman (mis. `type`, `status`) yang ikut dipertahankan. */
  extraParams?: Record<string, string | undefined>;
}) {
  const extras = Object.entries(extraParams ?? {}).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  const href = (from: string, to: string, keepBranch = true) => {
    const params = new URLSearchParams({ from, to });
    if (keepBranch && filters.branchId) params.set("branchId", filters.branchId);
    for (const [key, value] of extras) params.set(key, value);
    return `${pathname}?${params}`;
  };
  const presets = [
    { label: "Hari ini", from: today, to: today },
    { label: "7 hari", from: addDays(today, -6), to: today },
    { label: "30 hari", from: addDays(today, -29), to: today },
  ];
  const selectedBranch = branchOptions.find((b) => b.id === filters.branchId);
  const periodLabel =
    filters.fromKey === filters.toKey
      ? filters.fromKey
      : `${filters.fromKey} – ${filters.toKey}`;
  const activeFilterLabel = selectedBranch?.name ?? "Semua cabang";

  return (
    <section className="card p-3.5 sm:p-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">
            <CalendarRange className="size-3.5" />
            Periode
          </span>
          {presets.map((preset) => {
            const active =
              filters.fromKey === preset.from && filters.toKey === preset.to;
            return (
              <Link
                key={preset.label}
                href={href(preset.from, preset.to)}
                className={cn(
                  "inline-flex min-h-9 items-center rounded-full border px-3 py-2 text-xs font-semibold transition",
                  active
                    ? "border-espresso bg-espresso text-white"
                    : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                )}
              >
                {preset.label}
              </Link>
            );
          })}
        </div>
        <p className="text-xs font-medium text-muted-foreground">{periodLabel}</p>
      </div>

      <details className="group mt-3 border-t border-line/70 pt-3">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-0.5 sm:hidden [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <SlidersHorizontal className="size-4" />
              Filter tanggal & cabang
            </span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {periodLabel} · {activeFilterLabel}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
        </summary>

        <form
          method="get"
          action={pathname}
          className="mt-3 hidden gap-2.5 group-open:grid sm:mt-0 sm:grid sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_auto]"
        >
          {extras.map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <div>
            <label
              htmlFor="finance-from"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Dari tanggal
            </label>
            <input
              id="finance-from"
              name="from"
              type="date"
              defaultValue={filters.fromKey}
              className="input-base rounded-lg"
            />
          </div>
          <div>
            <label
              htmlFor="finance-to"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Sampai tanggal
            </label>
            <input
              id="finance-to"
              name="to"
              type="date"
              defaultValue={filters.toKey}
              className="input-base rounded-lg"
            />
          </div>
          <div>
            <label
              htmlFor="finance-branch"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Cabang
            </label>
            <select
              id="finance-branch"
              name="branchId"
              defaultValue={filters.branchId ?? ""}
              className="input-base rounded-lg pr-8"
            >
              <option value="">Semua cabang</option>
              {branchOptions.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className={buttonClass({
                size: "md",
                className: "flex-1 px-4",
              })}
            >
              <Filter className="size-4" />
              Terapkan
            </button>
            {filters.branchId ? (
              <Link
                href={href(filters.fromKey, filters.toKey, false)}
                className={buttonClass({
                  variant: "ghost",
                  size: "md",
                  className: "px-3",
                })}
              >
                Reset
              </Link>
            ) : null}
          </div>
        </form>
      </details>

      {selectedBranch ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
          Filter aktif:
          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-dark">
            {selectedBranch.name}
          </span>
        </div>
      ) : null}
    </section>
  );
}

export function FinanceExportLink({
  type,
  filters,
}: {
  type: "profit-loss" | "entries";
  filters: FinanceFilters;
}) {
  return (
    <Link
      href={`/api/admin/finance/export?type=${type}&${queryString(filters)}`}
      className={buttonClass({
        variant: "secondary",
        size: "sm",
        className: "min-h-11 text-sm sm:min-h-10",
      })}
      prefetch={false}
    >
      <ArrowDownToLine className="size-4" />
      Ekspor CSV
    </Link>
  );
}

/** Kerangka halaman keuangan: navigasi mobile, filter, lalu konten. */
export function FinanceShell({
  pathname,
  filters,
  extraParams,
  children,
}: {
  pathname: string;
  filters: FinanceFilters;
  extraParams?: Record<string, string | undefined>;
  children: ReactNode;
}) {
  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <FinanceMobileNav
        pathname={pathname}
        query={queryString(filters, filters.fromKey, filters.toKey, extraParams)}
      />
      {children}
    </div>
  );
}
