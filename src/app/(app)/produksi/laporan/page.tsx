import type { Metadata } from "next";
import Link from "next/link";
import {
  ChevronDown,
  CircleAlert,
  Coins,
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
  type ProductionReportMenu,
} from "@/queries/production-report";

export const metadata: Metadata = {
  title: "Laporan produksi",
};

const PATHNAME = "/produksi/laporan";

const money = (value: number | null) =>
  value === null ? "Belum ada" : formatRupiah(value);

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
  const withKitchen = totals.kitchenCost !== null;
  const unpriced = [...new Set(report.days.flatMap((day) => day.unpricedNames))];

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
          Berapa porsi yang jadi dan berapa modalnya.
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

      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Porsi jadi"
          value={formatNumber(totals.produced)}
          icon={<Factory className="size-4" />}
          accent="brand"
          hint={`${formatNumber(report.productionDayCount)} hari produksi, gagal ${formatNumber(totals.rejected)} porsi.`}
        />
        <StatCard
          label={withKitchen ? "Total modal" : "Modal bahan"}
          value={formatRupiah(totals.materialCost + (totals.kitchenCost ?? 0))}
          icon={<Wheat className="size-4" />}
          accent="leaf"
          hint={
            totals.kitchenCost === null ? (
              "Memakai harga bahan saat produksi dicatat."
            ) : (
              <>
                Bahan {formatRupiah(totals.materialCost)} + dapur{" "}
                {formatRupiah(totals.kitchenCost)}.{" "}
                <Link
                  href="/admin/biaya-dapur"
                  className="font-semibold text-brand hover:underline"
                >
                  Lihat biaya dapur
                </Link>
              </>
            )
          }
        />
        <StatCard
          label={withKitchen ? "Modal per porsi" : "Modal bahan per porsi"}
          value={money(
            withKitchen ? totals.fullPerPortion : totals.materialPerPortion,
          )}
          icon={<Coins className="size-4" />}
          accent="sun"
          hint={
            totals.fullPerPortion === null
              ? "Rata-rata dari produksi pada periode ini."
              : `Bahan ${money(totals.materialPerPortion)} + dapur ${money(totals.kitchenPerPortion)}.`
          }
        />
      </section>

      {totals.uncostedPortions > 0 ? (
        <Warning>
          {formatNumber(totals.uncostedPortions)} porsi (
          {report.menus
            .filter((menu) => menu.uncostedPortions > 0)
            .map((menu) => menu.name)
            .join(", ")}
          ) belum ada catatan bahannya. Total modal sebenarnya lebih besar, dan
          bahan per porsi dihitung dari{" "}
          {formatNumber(totals.produced - totals.uncostedPortions)} porsi
          lainnya.
        </Warning>
      ) : null}
      {unpriced.length > 0 ? (
        <Warning>
          Belum ada harga saat dicatat: {unpriced.join(", ")}. Modal sebenarnya
          lebih besar.
        </Warning>
      ) : null}

      {report.menus.length > 0 ? (
        <MenuSection menus={report.menus} withKitchen={withKitchen} />
      ) : null}

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-base font-bold text-ink">
            Per hari
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Ketuk tanggalnya untuk melihat bahan yang dipakai.
          </p>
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
          <>
            <div className={`${HEADER} ${dayGrid(withKitchen)}`} aria-hidden>
              <span>Tanggal</span>
              <span className="text-right">Porsi</span>
              <span className="text-right">Modal bahan</span>
              {withKitchen ? (
                <span className="text-right">Biaya dapur</span>
              ) : null}
              <span className="text-right">
                {withKitchen ? "Modal per porsi" : "Bahan per porsi"}
              </span>
              <span />
            </div>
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
          </>
        )}
      </section>
    </div>
  );
}

const HEADER =
  "hidden gap-3 border-b border-line/70 bg-[#fffaf3] px-5 py-2.5 text-xs font-semibold text-muted-foreground md:grid";

const dayGrid = (withKitchen: boolean) =>
  withKitchen
    ? "md:grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_7.5rem_8rem_1rem]"
    : "md:grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_8rem_1rem]";

const menuGrid = (withKitchen: boolean) =>
  withKitchen
    ? "md:grid-cols-[minmax(0,1fr)_4.5rem_8rem_8rem_8rem]"
    : "md:grid-cols-[minmax(0,1fr)_4.5rem_8rem]";

function MenuSection({
  menus,
  withKitchen,
}: {
  menus: ProductionReportMenu[];
  withKitchen: boolean;
}) {
  return (
    <section className="card overflow-hidden">
      <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
        <h2 className="font-display text-base font-bold text-ink">Per menu</h2>
      </div>
      <div className={`${HEADER} ${menuGrid(withKitchen)}`} aria-hidden>
        <span>Menu</span>
        <span className="text-right">Porsi</span>
        <span className="text-right">Bahan per porsi</span>
        {withKitchen ? (
          <>
            <span className="text-right">Dapur per porsi</span>
            <span className="text-right">Modal per porsi</span>
          </>
        ) : null}
      </div>
      <ul className="divide-y divide-line/70">
        {menus.map((menu) => {
          const noMaterial = menu.materialPerPortion === null;
          const material = noMaterial
            ? "Belum dicatat"
            : formatRupiah(menu.materialPerPortion!);
          const main = noMaterial
            ? "Belum lengkap"
            : money(withKitchen ? menu.fullPerPortion : menu.materialPerPortion);
          const mainClass = noMaterial
            ? "text-sm font-semibold text-[#8a6107]"
            : "font-display font-bold text-ink";
          return (
            <li
              key={menu.id}
              className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 text-sm sm:px-5 ${menuGrid(withKitchen)}`}
            >
              <span className="font-semibold break-words text-ink">
                {menu.name}
              </span>
              <span className={`text-right md:hidden ${mainClass}`}>{main}</span>
              <span className="col-span-2 text-xs text-muted-foreground md:hidden">
                {formatNumber(menu.produced)} porsi
                {withKitchen
                  ? ` · bahan ${noMaterial ? "belum dicatat" : material} · dapur ${money(menu.kitchenPerPortion)}`
                  : ""}
              </span>
              <span className="hidden text-right text-ink md:block">
                {formatNumber(menu.produced)}
              </span>
              {withKitchen ? (
                <>
                  <span
                    className={`hidden text-right md:block ${noMaterial ? "text-[#8a6107]" : "text-ink"}`}
                  >
                    {material}
                  </span>
                  <span className="hidden text-right text-ink md:block">
                    {money(menu.kitchenPerPortion)}
                  </span>
                </>
              ) : null}
              <span className={`hidden text-right md:block ${mainClass}`}>
                {main}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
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
  const withKitchen = day.kitchenCost !== null;
  const main = money(withKitchen ? day.fullPerPortion : day.materialPerPortion);
  return (
    <details open={open} className="group">
      <summary
        className={`grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto_1rem] items-center gap-x-3 gap-y-0.5 px-4 py-3.5 text-sm transition hover:bg-[#fffaf3] sm:px-5 [&::-webkit-details-marker]:hidden ${dayGrid(withKitchen)}`}
      >
        <div className="min-w-0 space-y-0.5">
          <p className="flex flex-wrap items-center gap-1.5 font-semibold text-ink">
            {formatDate(`${day.day}T12:00:00+07:00`, {
              weekday: "long",
              day: "numeric",
              month: "short",
              year: "numeric",
            })}
            {isToday ? <Badge tone="neutral">Hari ini</Badge> : null}
          </p>
          {day.produced > 0 ? (
            <p className="text-xs leading-relaxed text-muted-foreground">
              {day.menus
                .map((menu) => `${menu.name} ${formatNumber(menu.produced)}`)
                .join(", ")}
              {day.rejected > 0
                ? `, gagal ${formatNumber(day.rejected)}`
                : ""}
            </p>
          ) : (
            <p className="text-xs text-berry">Semua catatan dibatalkan</p>
          )}
        </div>
        {day.produced > 0 ? (
          <>
            <p className="text-right md:hidden">
              <span className="block font-display font-bold text-ink">
                {main}
              </span>
              <span className="block text-xs text-muted-foreground">
                per porsi
              </span>
            </p>
            <span className="hidden text-right text-ink md:block">
              {formatNumber(day.produced)}
            </span>
            <span className="hidden text-right text-ink md:block">
              {formatRupiah(day.materialCost)}
            </span>
            {day.kitchenCost === null ? null : (
              <span className="hidden text-right text-ink md:block">
                {formatRupiah(day.kitchenCost)}
              </span>
            )}
            <span className="hidden text-right font-display font-bold text-ink md:block">
              {main}
            </span>
          </>
        ) : null}
        <ChevronDown className="col-start-3 row-start-1 size-4 text-muted-foreground transition group-open:rotate-180 md:col-start-auto md:-col-end-1" />
        {day.produced > 0 ? (
          <p className="col-span-3 text-xs text-muted-foreground md:hidden">
            {formatNumber(day.produced)} porsi · bahan{" "}
            {formatRupiah(day.materialCost)}
            {day.kitchenCost === null
              ? ""
              : ` · dapur ${formatRupiah(day.kitchenCost)}`}
          </p>
        ) : null}
      </summary>

      <div className="space-y-3 border-t border-line/70 bg-[#fffaf3] px-4 py-4 sm:px-5">
        {day.uncostedPortions > 0 ? (
          <Warning>
            {formatNumber(day.uncostedPortions)} porsi dicatat tanpa bahan, jadi
            belum masuk hitungan modal. Daftarkan menunya di Atur adonan.
          </Warning>
        ) : null}
        {day.unpricedNames.length > 0 ? (
          <Warning>
            Belum ada harga saat dicatat: {day.unpricedNames.join(", ")}. Modal
            sebenarnya lebih besar.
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
