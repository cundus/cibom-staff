import type { ReactNode } from "react";
import Link from "next/link";
import {
  ArrowDownToLine,
  CalendarRange,
  ChevronDown,
  CircleAlert,
  Filter,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ReportMobileNav } from "@/components/report-mobile-nav";
import { ReportEntityFilterFields } from "@/components/report-entity-filter";
import { PageHeader } from "@/components/ui/page-header";
import { formatDate } from "@/lib/format";
import { addDays, reportQuery } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import type { ReportContext, ReportExportType } from "@/services/reports";

export function reportPeriodLabel(fromKey: string, toKey: string) {
  const at = (key: string) => `${key}T12:00:00+07:00`;
  if (fromKey === toKey) {
    return formatDate(at(fromKey), { day: "numeric", month: "long", year: "numeric" });
  }
  return `${formatDate(at(fromKey), { day: "numeric", month: "short" })} – ${formatDate(
    at(toKey),
    { day: "numeric", month: "short", year: "numeric" },
  )}`;
}

/**
 * Filter laporan (preset periode, tanggal, cabang, staff) yang dikirim lewat
 * GET ke `pathname`, jadi bisa dipakai di ringkasan maupun halaman detail.
 * Parameter tabel (`page`, `q`, `sort`) sengaja tidak dibawa saat filter berubah.
 */
export function ReportFilterBar({
  pathname,
  context,
  extraParams,
}: {
  pathname: string;
  context: ReportContext;
  /** Parameter khusus halaman yang ikut dipertahankan, mis. `{ method: "QRIS" }`. */
  extraParams?: Record<string, string | undefined>;
}) {
  const {
    filters,
    today,
    rangeWarning,
    branchOptions,
    staffOptions,
    businessUnitOptions,
  } = context;
  const { fromKey, toKey } = filters;
  const extras = Object.entries(extraParams ?? {}).filter(
    (entry): entry is [string, string] => Boolean(entry[1]),
  );
  const href = (patch: { from: string; to: string; keepEntity?: boolean }) => {
    const params = new URLSearchParams(
      reportQuery({
        fromKey: patch.from,
        toKey: patch.to,
        branchId: patch.keepEntity === false ? undefined : filters.branchId,
        staffId: patch.keepEntity === false ? undefined : filters.staffId,
        businessUnitId:
          patch.keepEntity === false ? undefined : filters.businessUnitId,
      }),
    );
    for (const [key, value] of extras) params.set(key, value);
    return `${pathname}?${params}`;
  };
  const presets = [
    { label: "Hari ini", from: today, to: today },
    { label: "7 hari", from: addDays(today, -6), to: today },
    { label: "30 hari", from: addDays(today, -29), to: today },
  ];
  const selectedBranch = branchOptions.find((b) => b.id === filters.branchId);
  const selectedStaff = staffOptions.find((s) => s.id === filters.staffId);
  const selectedUnit = businessUnitOptions.find(
    (unit) => unit.id === filters.businessUnitId,
  );
  const isFiltered = Boolean(
    filters.branchId || filters.staffId || filters.businessUnitId,
  );
  const activeFilterLabel =
    [selectedUnit?.name, selectedBranch?.name, selectedStaff?.name]
      .filter(Boolean)
      .join(" · ") || "Semua unit, cabang & staff";

  return (
    <section className="card p-3.5 sm:p-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 flex items-center gap-1.5 text-xs font-bold tracking-wide text-muted-foreground uppercase">
            <CalendarRange className="size-3.5" />
            Periode
          </span>
          {presets.map((preset) => {
            const active = fromKey === preset.from && toKey === preset.to;
            return (
              <Link
                key={preset.label}
                href={href({ from: preset.from, to: preset.to })}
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
        <p className="text-xs font-medium text-muted-foreground">
          {reportPeriodLabel(fromKey, toKey)}
        </p>
      </div>

      <details className="group mt-3 border-t border-line/70 pt-3 sm:[&::details-content]:[content-visibility:visible]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-xl px-0.5 sm:hidden [&::-webkit-details-marker]:hidden">
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
              <SlidersHorizontal className="size-4" />
              Filter tanggal & entitas
            </span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {reportPeriodLabel(fromKey, toKey)} · {activeFilterLabel}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
        </summary>

        <form
          key={`${fromKey}|${toKey}|${filters.businessUnitId ?? ""}|${filters.branchId ?? ""}|${filters.staffId ?? ""}`}
          method="get"
          action={pathname}
          className="mt-3 hidden gap-2.5 group-open:grid sm:mt-0 sm:grid sm:grid-cols-2 lg:grid-cols-[repeat(5,minmax(0,1fr))_auto]"
        >
          {extras.map(([key, value]) => (
            <input key={key} type="hidden" name={key} value={value} />
          ))}
          <div>
            <label
              htmlFor="from"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Dari tanggal
            </label>
            <input
              id="from"
              name="from"
              type="date"
              defaultValue={fromKey}
              className="input-base rounded-lg"
            />
          </div>
          <div>
            <label
              htmlFor="to"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Sampai tanggal
            </label>
            <input
              id="to"
              name="to"
              type="date"
              defaultValue={toKey}
              className="input-base rounded-lg"
            />
          </div>
          <ReportEntityFilterFields
            businessUnits={businessUnitOptions}
            branches={branchOptions}
            initialBusinessUnitId={filters.businessUnitId}
            initialBranchId={filters.branchId}
          />
          <div>
            <label
              htmlFor="staffId"
              className="mb-1 block text-xs font-semibold text-muted-foreground"
            >
              Staff
            </label>
            <select
              id="staffId"
              name="staffId"
              defaultValue={filters.staffId ?? ""}
              className="input-base rounded-lg pr-8"
            >
              <option value="">Semua staff</option>
              {staffOptions.map((staff) => (
                <option key={staff.id} value={staff.id}>
                  {staff.name}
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
            {isFiltered ? (
              <Link
                href={href({ from: fromKey, to: toKey, keepEntity: false })}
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

      {isFiltered ? (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-foreground">Filter aktif:</span>
          {selectedUnit ? <Badge tone="brand">{selectedUnit.name}</Badge> : null}
          {selectedBranch ? <Badge tone="brand">{selectedBranch.name}</Badge> : null}
          {selectedStaff ? <Badge tone="neutral">{selectedStaff.name}</Badge> : null}
          <Link
            href={href({ from: fromKey, to: toKey, keepEntity: false })}
            className="ml-1 text-xs font-semibold text-brand hover:underline"
          >
            Reset filter
          </Link>
        </div>
      ) : null}
      {rangeWarning ? (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-[#8a6107]">
          <CircleAlert className="size-3.5 shrink-0" />
          {rangeWarning}
        </p>
      ) : null}
    </section>
  );
}

export function ReportExportLink({
  type,
  context,
  extraParams,
}: {
  type: ReportExportType;
  context: ReportContext;
  extraParams?: Record<string, string | undefined>;
}) {
  const params = new URLSearchParams(reportQuery(context.filters));
  params.set("type", type);
  for (const [key, value] of Object.entries(extraParams ?? {})) {
    if (value) params.set(key, value);
  }
  return (
    <Link
      href={`/api/admin/reports/export?${params}`}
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

/** Kerangka halaman detail laporan: navigasi mobile, judul, ekspor, dan filter. */
export function ReportDetailPage({
  pathname,
  title,
  description,
  context,
  exportType,
  extraParams,
  children,
}: {
  pathname: string;
  title: string;
  description: string;
  context: ReportContext;
  exportType: ReportExportType;
  extraParams?: Record<string, string | undefined>;
  children: ReactNode;
}) {
  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <ReportMobileNav pathname={pathname} query={reportQuery(context.filters)} />
      <PageHeader
        eyebrow="Laporan penjualan"
        title={title}
        description={description}
        actions={
          <ReportExportLink
            type={exportType}
            context={context}
            extraParams={extraParams}
          />
        }
      />
      <ReportFilterBar
        pathname={pathname}
        context={context}
        extraParams={extraParams}
      />
      {children}
    </div>
  );
}

export { ReportMobileNav } from "@/components/report-mobile-nav";
