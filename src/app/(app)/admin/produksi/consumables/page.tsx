import type { Metadata } from "next";
import {
  Building2,
  ChevronDown,
  CircleAlert,
  Coins,
  Package,
  ReceiptText,
  ShoppingBasket,
  Wallet,
} from "lucide-react";
import { FinancePeriodPicker } from "@/components/finance-period-picker";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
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
import {
  formatDate,
  formatNumber,
  formatRupiah,
  jakartaDateKey,
} from "@/lib/format";
import {
  rawMaterialCategoryLabel,
  SUPPLY_USAGE_MIN_PORTIONS,
  SUPPLY_USAGE_START_DAY,
  type SupplyUsagePhase,
  type SupplyUsageStatus,
} from "@/lib/inventory";
import { addMonths, monthLabel, monthRange, periodMode } from "@/lib/period";
import { parseReportFilters } from "@/lib/report-filters";
import { cn } from "@/lib/utils";
import {
  getConsumablesReport,
  type ConsumablesReport,
} from "@/queries/inventory-reports";

export const metadata: Metadata = {
  title: "Pemakaian barang gerobak",
};

const PATHNAME = "/admin/produksi/consumables";

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

type UsageGroup = ConsumablesReport["groups"][number];
type UsageRow = UsageGroup["rows"][number];

const STATUS: Record<
  SupplyUsageStatus,
  { label: string; tone: "danger" | "warning" | "success" | "neutral"; note: string | null }
> = {
  HIGH: {
    label: "Boros",
    tone: "danger",
    note: "Lebih dari 130% rata-rata. Lihat barang mana yang paling besar, dan cek apakah masih banyak sisa di gerobak.",
  },
  TOO_LOW: {
    label: "Perlu dicek",
    tone: "warning",
    note: "Kurang dari setengah rata-rata. Kemungkinan ada barang yang diambil tanpa dicatat.",
  },
  NORMAL: { label: "Wajar", tone: "success", note: null },
  NOT_ENOUGH: {
    label: "Data belum cukup",
    tone: "neutral",
    note: `Baru dinilai setelah terjual ${SUPPLY_USAGE_MIN_PORTIONS} porsi pada periode ini.`,
  },
  NOT_JUDGED: { label: "Belum dinilai", tone: "neutral", note: null },
  NO_DELIVERY: {
    label: "Belum ada kiriman",
    tone: "neutral",
    note: "Kiriman gudang ke cabang ini belum pernah dicatat.",
  },
};

const PHASE_NOTE: Record<SupplyUsagePhase, { title: string; text: string } | null> = {
  TRIAL: {
    title: "Masa percobaan",
    text: `Pencatatan sebelum ${formatDate(SUPPLY_USAGE_START_DAY)} belum lengkap, jadi angkanya hanya gambaran. Cabang tidak dinilai dan tidak dibandingkan dengan bulan lain.`,
  },
  RUNNING: {
    title: "Belum selesai",
    text: "Barang dikirim lebih dulu daripada terjualnya, jadi biaya di awal bulan tampak mahal. Tanda boros muncul setelah bulannya selesai.",
  },
  PARTIAL: {
    title: "Bukan satu bulan penuh",
    text: "Angkanya bisa dilihat, tetapi cabang hanya dinilai untuk satu bulan penuh.",
  },
  FULL_MONTH: null,
};

type PreviousMonth = { label: string; report: ConsumablesReport };

/** Biaya per porsi satu cabang bulan lalu, bila datanya cukup. */
function previousCost(previous: PreviousMonth | null, branchId: string) {
  const row = previous?.report.groups
    .flatMap((group) => group.rows)
    .find((item) => item.branchId === branchId);
  return row && row.hasDelivery && row.itemsSold >= SUPPLY_USAGE_MIN_PORTIONS
    ? row.costPerItem
    : null;
}

function BranchUsage({
  row,
  previous,
  showChange,
}: {
  row: UsageRow;
  previous: PreviousMonth | null;
  /** Hanya setelah bulannya selesai; sebelumnya kenaikannya semu. */
  showChange: boolean;
}) {
  const status = STATUS[row.status];
  const before = previousCost(previous, row.branchId);
  const change =
    showChange &&
    before !== null &&
    row.costPerItem !== null &&
    row.status !== "NOT_ENOUGH"
      ? row.costPerItem - before
      : null;
  return (
    <details className="group border-b border-line/70 last:border-b-0">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 px-4 py-3 hover:bg-canvas/60 sm:px-5 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-semibold text-ink">{row.branchName}</span>
            <Badge tone={status.tone} className="px-1.5 py-0.5 text-xs">
              {status.label}
            </Badge>
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {row.hasDelivery
              ? `${formatRupiah(row.cost)} untuk ${formatNumber(row.itemsSold)} porsi`
              : "Belum bisa dihitung"}
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="block font-bold text-ink tabular-nums">
            {row.costPerItem === null ? "–" : formatRupiah(row.costPerItem)}
          </span>
          {row.variancePct !== null ? (
            <span className="block text-xs text-muted-foreground tabular-nums">
              {row.variancePct > 0 ? "+" : ""}
              {formatNumber(row.variancePct)}% dari rata-rata
            </span>
          ) : null}
          {change !== null ? (
            <span
              className={cn(
                "block text-xs tabular-nums",
                change > 0 ? "text-berry" : "text-muted-foreground",
              )}
            >
              {change === 0
                ? "sama dengan bulan lalu"
                : `${change > 0 ? "naik" : "turun"} ${formatRupiah(Math.abs(change))}`}
            </span>
          ) : null}
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-2 bg-canvas/60 px-4 py-3 text-sm sm:px-5">
        {status.note ? <p className="text-ink">{status.note}</p> : null}
        {previous && before !== null ? (
          <p className="text-ink">
            {previous.label}: {formatRupiah(before)} / porsi
          </p>
        ) : null}
        {row.countedFrom ? (
          <p className="text-xs text-muted-foreground">
            Dihitung sejak {formatDate(row.countedFrom)}, saat kiriman gudang
            pertama dicatat.
          </p>
        ) : null}
        {row.items.length > 0 ? (
          <ul>
            {row.items.map((item, index) => (
              <li key={index} className="flex justify-between gap-4 py-1.5">
                <span className="min-w-0 break-words text-ink">
                  {item.name}
                  <span className="block text-xs text-muted-foreground">
                    {item.qtyLabel ?? "Dibeli dari laci"}
                  </span>
                </span>
                <span className="shrink-0 text-right text-ink tabular-nums">
                  {formatRupiah(item.amount)}
                  {row.itemsSold > 0 ? (
                    <span className="block text-xs text-muted-foreground">
                      {formatRupiah(Math.round(item.amount / row.itemsSold))} / porsi
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground">
            Tidak ada barang yang tercatat pada periode ini.
          </p>
        )}
      </div>
    </details>
  );
}

export default async function ConsumablesReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAnyPermission(["reports:view", "finance:view"]);

  const params = await searchParams;
  const today = jakartaDateKey();
  const thisMonth = monthRange(today.slice(0, 7));
  const { filters, rangeWarning } = parseReportFilters({
    from: firstValue(params.from) ?? thisMonth.from,
    to: firstValue(params.to) ?? thisMonth.to,
  });

  // Pembanding hanya bulan resmi; masa percobaan tidak ikut.
  const previousMonth = addMonths(filters.fromKey.slice(0, 7), -1);
  const previousRange = monthRange(previousMonth);
  const hasPrevious =
    periodMode(filters.fromKey, filters.toKey) === "month" &&
    previousRange.from >= SUPPLY_USAGE_START_DAY;
  const [report, previousReport] = await Promise.all([
    getConsumablesReport({ fromKey: filters.fromKey, toKey: filters.toKey }),
    hasPrevious
      ? getConsumablesReport({
          fromKey: previousRange.from,
          toKey: previousRange.to,
        })
      : null,
  ]);
  const previous = previousReport && {
    label: monthLabel(previousMonth),
    report: previousReport,
  };
  const previousAverage = (unitName: string) =>
    previous?.report.groups.find((group) => group.businessUnitName === unitName)
      ?.average ?? null;
  const phaseNote = PHASE_NOTE[report.phase];

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Keuangan"
        title="Pemakaian barang gerobak"
        description="Minyak, bumbu, plastik, gas, dan kemasan yang dipakai tiap cabang untuk satu porsi terjual. Ini bukan modal lengkap: bahan adonan, biaya dapur, dan uang harian tidak termasuk."
      />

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

      {phaseNote ? (
        <div className="flex items-start gap-2.5 rounded-2xl bg-sun-soft px-4 py-3 text-sm leading-relaxed text-[#8a6107]">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <p>
            <strong>{phaseNote.title}.</strong> {phaseNote.text}
          </p>
        </div>
      ) : null}

      <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Barang dipakai gerobak"
          value={formatRupiah(report.branchConsumablesCost)}
          hint={
            report.kitchenConsumablesCost > 0
              ? `Kiriman gudang + belanja dari laci. Dapur ${formatRupiah(report.kitchenConsumablesCost)} dihitung terpisah.`
              : "Kiriman gudang + belanja dari laci yang disetujui."
          }
          icon={<Wallet className="size-4" />}
          accent="sun"
        />
        <StatCard
          label="Porsi terjual"
          value={`${formatNumber(report.totalItemsSold)} porsi`}
          hint="Dihitung sejak kiriman gudang pertama di tiap cabang."
          icon={<ReceiptText className="size-4" />}
          accent="leaf"
        />
        {report.groups.map((group) => {
          const before = previousAverage(group.businessUnitName);
          return (
            <StatCard
              key={group.businessUnitName}
              label={`Rata-rata ${group.businessUnitName}`}
              value={
                group.average === null
                  ? "Belum ada"
                  : `${formatRupiah(group.average)} / porsi`
              }
              hint={
                previous && before !== null
                  ? `${previous.label}: ${formatRupiah(before)} / porsi.`
                  : "Tanpa cabang yang datanya belum cukup atau terlalu rendah."
              }
              icon={<Coins className="size-4" />}
              accent="dark"
            />
          );
        })}
      </div>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          Yang dihitung adalah barang yang <strong>dikirim</strong>, jadi sisa di
          gerobak ikut dianggap terpakai. Barang yang diambil tanpa dicatat tidak
          terlihat di sini.
        </p>
      </div>

      {report.groups.length > 0 ? (
        report.groups.map((group) => (
          <section key={group.businessUnitName} className="card overflow-hidden">
            <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
              <h2 className="font-display text-base font-bold text-ink">
                {group.businessUnitName}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Biaya per porsi, tertinggi di atas. Ketuk cabang untuk melihat
                barangnya.
              </p>
            </div>
            {group.rows.map((row) => (
              <BranchUsage
                key={row.branchId}
                row={row}
                previous={previous}
                showChange={report.phase === "FULL_MONTH"}
              />
            ))}
          </section>
        ))
      ) : (
        <EmptyState
          icon={<Building2 className="size-5" />}
          title="Belum ada cabang"
          description="Tambahkan cabang aktif terlebih dahulu."
        />
      )}

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-1 border-b border-line/80 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Belanja barang pendukung oleh pusat
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Dari nota di menu Belanja barang. Hanya informasi; menjadi biaya saat barangnya dikirim.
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
              title="Belum ada nota belanja"
              description="Catat belanja bahan kategori Bahan Pendukung atau Kemasan di menu Belanja barang pada periode ini."
            />
          </div>
        )}
      </section>

    </div>
  );
}
