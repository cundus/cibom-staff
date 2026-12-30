import type { Metadata } from "next";
import Link from "next/link";
import {
  ChevronDown,
  CircleAlert,
  Coins,
  CookingPot,
  Factory,
  Wheat,
} from "lucide-react";
import { FinancePeriodPicker } from "@/components/finance-period-picker";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import {
  formatDate,
  formatNumber,
  formatRupiah,
  formatTime,
  jakartaDateKey,
} from "@/lib/format";
import { formatPackQty } from "@/lib/inventory";
import { monthRange } from "@/lib/period";
import { parseReportFilters } from "@/lib/report-filters";
import {
  getProductionReport,
  type ProductionReportDay,
} from "@/queries/production-report";

export const metadata: Metadata = {
  title: "Laporan produksi",
};

const PATHNAME = "/produksi/laporan";

const perPortion = (value: number | null) =>
  value === null ? "Belum ada" : `${formatRupiah(value)}/porsi`;

export default async function ProductionReportPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("product_hpp:view");
  const params = await searchParams;
  // Tanpa pilihan periode, tampilkan bulan ini.
  const thisMonth = monthRange(jakartaDateKey().slice(0, 7));
  const { filters, today, rangeWarning } = parseReportFilters(
    params.from || params.to ? params : thisMonth,
  );
  const report = await getProductionReport({
    fromKey: filters.fromKey,
    toKey: filters.toKey,
    includeKitchenCost: user.role === "OWNER",
  });
  const { totals } = report;

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div>
        <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
          <Factory className="size-3.5" />
          Produksi
        </div>
        <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
          Laporan produksi
        </h1>
        <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
          Bahan yang dipakai, porsi yang jadi, dan modalnya setiap hari. Ketuk
          tanggalnya untuk melihat rincian.
        </p>
      </div>

      <section className="card p-3.5 sm:p-4">
        <FinancePeriodPicker
          pathname={PATHNAME}
          query=""
          fromKey={filters.fromKey}
          toKey={filters.toKey}
          today={today}
        />
        {rangeWarning ? (
          <p className="mt-2 flex items-center gap-1.5 text-xs text-[#8a6107]">
            <CircleAlert className="size-3.5 shrink-0" />
            {rangeWarning}
          </p>
        ) : null}
      </section>

      <section
        className={`grid gap-3 sm:grid-cols-2 ${totals.kitchenCost === null ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}
      >
        <StatCard
          label="Porsi jadi"
          value={formatNumber(totals.produced)}
          icon={<Factory className="size-4" />}
          accent="brand"
          hint={`${formatNumber(report.productionDayCount)} hari produksi, gagal ${formatNumber(totals.rejected)} porsi.`}
        />
        <StatCard
          label="Modal bahan"
          value={formatRupiah(totals.materialCost)}
          icon={<Wheat className="size-4" />}
          accent="leaf"
          hint="Memakai harga bahan saat produksi dicatat."
        />
        <StatCard
          label="Modal bahan per porsi"
          value={
            totals.materialPerPortion === null
              ? "Belum ada"
              : formatRupiah(totals.materialPerPortion)
          }
          icon={<Coins className="size-4" />}
          accent="sun"
          hint="Rata-rata dari produksi pada periode ini."
        />
        {totals.kitchenCost === null ? null : (
          <StatCard
            label="Biaya dapur"
            value={formatRupiah(totals.kitchenCost)}
            icon={<CookingPot className="size-4" />}
            accent="brand"
            hint={
              <>
                Gaji, listrik, sewa, dan lain-lain untuk hari yang ada
                produksinya.{" "}
                <Link
                  href="/admin/biaya-dapur"
                  className="font-semibold text-brand hover:underline"
                >
                  Lihat biaya
                </Link>
              </>
            }
          />
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-base font-bold text-ink">
            Riwayat per hari
          </h2>
        </div>
        {report.days.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Factory className="size-5" />}
              title="Belum ada produksi"
              description="Tidak ada produksi yang dicatat pada periode ini."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {report.days.map((day) => (
              <li key={day.day}>
                <DayReport
                  day={day}
                  isToday={day.day === today}
                  open={report.days.length === 1}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function DayReport({
  day,
  isToday,
  open,
}: {
  day: ProductionReportDay;
  isToday: boolean;
  open: boolean;
}) {
  const unpriced = day.materials.filter((item) => item.unpriced);
  return (
    <details open={open} className="group">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-4 py-3.5 transition hover:bg-[#fffaf3] sm:px-5 [&::-webkit-details-marker]:hidden">
        <div className="min-w-0 flex-1 space-y-1">
          <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
            {formatDate(`${day.day}T12:00:00+07:00`, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            {isToday ? <Badge tone="neutral">Hari ini</Badge> : null}
          </p>
          {day.produced > 0 ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              Jadi {formatNumber(day.produced)} porsi
              {day.rejected > 0
                ? `, gagal ${formatNumber(day.rejected)} porsi`
                : ""}
            </p>
          ) : (
            <p className="text-xs text-berry">Semua catatan dibatalkan</p>
          )}
          {day.materials.length > 0 ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {day.materials
                .map((item) => `${item.name} ${formatPackQty(item.qtyUsed, item)}`)
                .join(", ")}
            </p>
          ) : null}
        </div>
        {day.produced > 0 ? (
          <div className="shrink-0 text-right">
            <p className="font-display font-bold text-ink">
              {formatRupiah(day.materialCost)}
            </p>
            <p className="text-xs text-muted-foreground">
              {perPortion(day.materialPerPortion)}
            </p>
          </div>
        ) : null}
        <ChevronDown className="mt-0.5 size-4 shrink-0 text-muted-foreground transition group-open:rotate-180" />
      </summary>

      <div className="space-y-3 border-t border-line/70 bg-[#fffaf3] px-4 py-4 sm:px-5">
        {day.uncostedPortions > 0 ? (
          <Warning>
            {formatNumber(day.uncostedPortions)} porsi dicatat tanpa bahan, jadi
            belum masuk hitungan modal. Daftarkan menunya di Atur adonan.
          </Warning>
        ) : null}
        {unpriced.length > 0 ? (
          <Warning>
            Belum ada harga saat dicatat:{" "}
            {unpriced.map((item) => item.name).join(", ")}. Modal sebenarnya
            lebih besar.
          </Warning>
        ) : null}

        {day.produced > 0 && day.kitchenCost !== null ? (
          <dl className="space-y-1.5 rounded-xl border border-line bg-white px-3.5 py-3 text-sm">
            <Line label="Modal bahan" value={formatRupiah(day.materialCost)} />
            <Line label="Biaya dapur sehari" value={formatRupiah(day.kitchenCost)} />
            <Line
              label="Total modal sehari"
              value={formatRupiah(day.materialCost + day.kitchenCost)}
              strong
            />
            <Line
              label="Per porsi, termasuk biaya dapur"
              value={
                day.fullPerPortion === null
                  ? "Belum bisa dihitung"
                  : formatRupiah(day.fullPerPortion)
              }
              strong
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              Per porsi baru benar bila semua produksi tanggal ini sudah dicatat.
            </p>
          </dl>
        ) : null}

        {day.records.map((record) => (
          <article
            key={record.id}
            className="overflow-hidden rounded-xl border border-line bg-white"
          >
            <div className="space-y-1 px-3.5 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-sm font-bold text-ink">
                  {record.name}
                  {record.voided ? (
                    <Badge tone="danger">Dibatalkan</Badge>
                  ) : null}
                </h3>
                <span className="text-xs text-muted-foreground">
                  Dicatat {formatDate(record.createdAt)}{" "}
                  {formatTime(record.createdAt)}
                  {record.createdByName ? ` oleh ${record.createdByName}` : ""}
                </span>
              </div>
              {record.voided ? (
                <p className="text-xs leading-relaxed text-berry">
                  Tidak ikut dihitung. Dibatalkan oleh{" "}
                  {record.voided.byName ?? "Sistem"}: {record.voided.reason}
                </p>
              ) : null}
              {record.note ? (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {record.note}
                </p>
              ) : null}
            </div>

            <ul className="divide-y divide-line/70 border-t border-line/70">
              {record.outputs.map((output) => (
                <li
                  key={output.batchId}
                  className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold break-words text-ink">
                      {output.productName}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Jadi {formatNumber(output.produced)}
                      {output.rejected > 0
                        ? `, gagal ${formatNumber(output.rejected)}`
                        : ""}
                      {record.voided
                        ? ""
                        : `, sisa di dapur ${formatNumber(output.remaining)}`}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      {output.batchCode}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    {record.materials.length > 0 ? (
                      <>
                        <p className="font-semibold text-ink">
                          {formatRupiah(output.materialCost)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {perPortion(output.unitHpp)}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Bahan tidak dicatat
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>

            {record.materials.length > 0 ? (
              <dl className="space-y-1.5 border-t border-line/70 px-3.5 py-3 text-sm">
                {record.materials.map((item) => (
                  <Line
                    key={item.id}
                    label={`${item.name} ${formatPackQty(item.qtyUsed, item)}`}
                    value={item.unpriced ? "Belum ada harga" : formatRupiah(item.cost)}
                  />
                ))}
                <Line
                  label="Total bahan"
                  value={formatRupiah(record.materialCost)}
                  strong
                />
              </dl>
            ) : null}
          </article>
        ))}
      </div>
    </details>
  );
}

function Line({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex justify-between gap-3">
      <dt
        className={
          strong ? "font-semibold text-ink" : "min-w-0 text-muted-foreground"
        }
      >
        {label}
      </dt>
      <dd className={strong ? "shrink-0 font-bold text-ink" : "shrink-0 text-ink"}>
        {value}
      </dd>
    </div>
  );
}

function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl border border-sun-soft bg-sun-soft/60 px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
