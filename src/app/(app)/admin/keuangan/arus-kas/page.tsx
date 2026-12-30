import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Clock3,
  Landmark,
  QrCode,
  Scale,
  Wallet,
} from "lucide-react";
import {
  FinanceFilterBar,
  FinanceShell,
} from "@/components/finance-page";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { requirePermission } from "@/lib/auth";
import type { RawSearchParams } from "@/lib/data-table";
import { formatRupiah } from "@/lib/format";
import { parseReportFilters } from "@/lib/report-filters";
import { getCashflowSummary } from "@/queries";
import {
  getCachedAllBranchOptions,
  getCachedBusinessUnits,
} from "@/queries/master-cache";
import { cn } from "@/lib/utils";

export const metadata: Metadata = {
  title: "Arus kas",
};

const PATHNAME = "/admin/keuangan/arus-kas";

function FlowRow({
  label,
  amount,
  tone,
}: {
  label: string;
  amount: number;
  tone: "in" | "out";
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
      <span className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <span
          className={cn(
            "grid size-6 shrink-0 place-items-center rounded-lg",
            tone === "in"
              ? "bg-leaf-soft text-leaf"
              : "bg-berry-soft text-berry",
          )}
        >
          {tone === "in" ? (
            <ArrowDownLeft className="size-3.5" />
          ) : (
            <ArrowUpRight className="size-3.5" />
          )}
        </span>
        <span className="truncate">{label}</span>
      </span>
      <span
        className={cn(
          "shrink-0 font-bold",
          tone === "in" ? "text-leaf" : "text-berry",
        )}
      >
        {formatRupiah(amount)}
      </span>
    </div>
  );
}

export default async function CashflowPage({
  searchParams,
}: {
  searchParams: Promise<RawSearchParams>;
}) {
  await requirePermission("finance:view");
  const params = await searchParams;
  const { filters, today, rangeWarning } = parseReportFilters(params);
  const [summary, branchOptions, businessUnitOptions] = await Promise.all([
    getCashflowSummary(filters),
    getCachedAllBranchOptions(),
    getCachedBusinessUnits(),
  ]);

  const hasPending =
    summary.pendingSettlementCount > 0 ||
    summary.pendingQrisAmount > 0 ||
    summary.pendingExpenseAmount > 0;

  return (
    <FinanceShell
      pathname={PATHNAME}
      filters={filters}
    >
      <PageHeader
        eyebrow="Keuangan"
        title="Arus kas"
        description="Hanya uang yang sudah terverifikasi/final yang dihitung sebagai arus kas. Dana yang masih pending ditampilkan terpisah."
      />

      <FinanceFilterBar
        pathname={PATHNAME}
        filters={filters}
        today={today}
        rangeWarning={rangeWarning}
        branchOptions={branchOptions}
        businessUnitOptions={businessUnitOptions}
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <StatCard
          label="Kas masuk terverifikasi"
          value={formatRupiah(summary.totalInflow)}
          icon={<ArrowDownLeft className="size-4" />}
          accent="leaf"
          hint="Setoran shift verified + QRIS verified + pemasukan umum."
        />
        <StatCard
          label="Kas keluar"
          value={formatRupiah(summary.totalOutflow)}
          icon={<ArrowUpRight className="size-4" />}
          accent="sun"
          hint="Buku kas dan belanja barang. Pengeluaran shift sudah dipotong dari setoran."
        />
        <StatCard
          label="Arus kas bersih"
          value={formatRupiah(summary.netCashflow)}
          icon={<Scale className="size-4" />}
          accent={summary.netCashflow >= 0 ? "dark" : "sun"}
          hint="Kas masuk terverifikasi − kas keluar."
        />
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Kas masuk terverifikasi
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Dana yang sudah benar-benar diterima.
              </p>
            </div>
            <Badge tone="success" className="px-2 py-0.5 text-xs">
              {formatRupiah(summary.totalInflow)}
            </Badge>
          </div>
          <div className="divide-y divide-line/70">
            <FlowRow
              label="Setoran tunai shift (sudah dipotong pengeluaran shift)"
              amount={summary.verifiedCashSettlement}
              tone="in"
            />
            <FlowRow
              label="Pembayaran QRIS (verified)"
              amount={summary.verifiedQris}
              tone="in"
            />
            <FlowRow
              label="Pemasukan umum (buku kas)"
              amount={summary.otherIncome}
              tone="in"
            />
          </div>
        </div>

        <div className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
            <div>
              <h2 className="font-display text-base font-bold text-ink">
                Kas keluar
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pengeluaran yang sudah disetujui/dicatat aktif.
              </p>
            </div>
            <Badge tone="danger" className="px-2 py-0.5 text-xs">
              {formatRupiah(summary.totalOutflow)}
            </Badge>
          </div>
          <div className="divide-y divide-line/70">
            <FlowRow
              label="Pengeluaran umum (buku kas)"
              amount={summary.generalExpenses}
              tone="out"
            />
            <p className="px-4 py-3 text-sm leading-relaxed text-muted-foreground sm:px-5">
              Pengeluaran shift{" "}
              <strong className="text-ink">
                {formatRupiah(summary.approvedShiftExpenses)}
              </strong>{" "}
              tidak dijumlahkan di sini karena uangnya sudah diambil dari laci
              sebelum disetor.
            </p>
          </div>
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-start justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="flex items-center gap-1.5 font-display text-base font-bold text-ink">
              <Clock3 className="size-4 text-[#8a6107]" />
              Dana masih pending
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Belum mengurangi/menambah arus kas final sampai diproses admin.
            </p>
          </div>
          {!hasPending ? (
            <Badge tone="success" className="px-2 py-0.5 text-xs">
              Tidak ada pending
            </Badge>
          ) : null}
        </div>

        {hasPending ? (
          <div className="divide-y divide-line/70">
            <Link
              href="/admin/persetujuan/setoran"
              className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                <Banknote className="size-4 shrink-0 text-muted-foreground" />
                <span>
                  {summary.pendingSettlementCount} setoran shift belum diverifikasi
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-bold text-[#8a6107]">
                {formatRupiah(summary.pendingSettlementAmount)}
                <ArrowRight className="size-3.5" />
              </span>
            </Link>
            <Link
              href="/admin/persetujuan/qris"
              className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                <QrCode className="size-4 shrink-0 text-muted-foreground" />
                QRIS menunggu rekonsiliasi
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-bold text-[#8a6107]">
                {formatRupiah(summary.pendingQrisAmount)}
                <ArrowRight className="size-3.5" />
              </span>
            </Link>
            <Link
              href="/admin/persetujuan/pengeluaran"
              className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#fffaf3] sm:px-5"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm text-ink">
                <Wallet className="size-4 shrink-0 text-muted-foreground" />
                Pengeluaran shift menunggu persetujuan
              </span>
              <span className="flex shrink-0 items-center gap-1.5 text-sm font-bold text-[#8a6107]">
                {formatRupiah(summary.pendingExpenseAmount)}
                <ArrowRight className="size-3.5" />
              </span>
            </Link>
          </div>
        ) : (
          <div className="flex items-center gap-2 px-4 py-4 text-sm text-muted-foreground sm:px-5">
            <Landmark className="size-4" />
            Semua setoran, QRIS, dan pengeluaran sudah final pada periode ini.
          </div>
        )}
      </section>
    </FinanceShell>
  );
}
