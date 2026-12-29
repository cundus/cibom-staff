import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  Banknote,
  CalendarDays,
  ChevronRight,
  Clock3,
  History,
  ReceiptText,
  Scale,
  Store,
  Wallet,
} from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { ReversalBadge } from "@/components/reversal-badge";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth";
import {
  formatDate,
  formatRupiah,
  formatTime,
} from "@/lib/format";
import { getActiveShiftSummary, getStaffShiftHistory } from "@/queries";

export const metadata: Metadata = {
  title: "Riwayat shift",
};

/** Jumlah shift terbaru yang dimuat; ringkasan di atas dihitung dari ini. */
const HISTORY_LIMIT = 40;

export default async function HistoryPage() {
  const user = await requirePermission("shift:operate");
  const [activeShift, history] = await Promise.all([
    getActiveShiftSummary(user.id),
    getStaffShiftHistory(user.id, HISTORY_LIMIT),
  ]);
  // Bila batas tercapai, ringkasan hanya mencakup shift terbaru, bukan semua.
  const scopeHint =
    history.length >= HISTORY_LIMIT ? `Dari ${HISTORY_LIMIT} shift terakhir` : undefined;
  const closedShifts = history.filter((shift) => shift.status === "CLOSED");
  // Uang shift yang ditutup sistem belum dihitung, jadi omzetnya disembunyikan
  // seperti shift berjalan.
  const totalSales = closedShifts.reduce(
    (sum, shift) => sum + (shift.incomplete ? 0 : shift.ownSales),
    0,
  );
  const totalTransactions = closedShifts.reduce(
    (sum, shift) => sum + shift.ownTransactions,
    0,
  );
  const mismatchCount = closedShifts.filter(
    (shift) => (shift.cashDifference ?? 0) !== 0,
  ).length;

  const groups: { label: string; shifts: typeof closedShifts }[] = [];
  for (const shift of closedShifts) {
    const label = formatDate(shift.openedAt, {
      month: "long",
      year: "numeric",
    });
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.shifts.push(shift);
    else groups.push({ label, shifts: [shift] });
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <History className="size-3.5" />
            Catatan jualanmu
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Riwayat shift
          </h1>
          <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
            Semua shift yang kamu jalankan, lengkap dengan omzet dan selisih
            kasnya.
          </p>
        </div>
        {!activeShift ? (
          <Link
            href="/shift/open"
            className={buttonClass({ size: "sm", className: "w-fit" })}
          >
            Buka shift baru
            <ArrowRight className="size-3.5" />
          </Link>
        ) : null}
      </div>

      {activeShift ? (
        <Link
          href="/shift/pos"
          className="group flex items-center gap-3 rounded-2xl border border-[#f0d8c5] bg-[#fff1e5] p-3.5 transition hover:border-brand/40 sm:p-4"
        >
          <span className="relative grid size-10 shrink-0 place-items-center rounded-xl bg-white text-brand shadow-sm">
            <span className="absolute top-1 right-1 size-1.5 rounded-full bg-leaf" />
            <Store className="size-4.5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold tracking-[0.08em] text-brand uppercase">
              Shift sedang berjalan
            </p>
            <p className="mt-0.5 truncate text-sm font-bold text-ink">
              {activeShift.branchName}
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-xs font-bold text-brand">
            Buka kasir
            <ChevronRight className="size-3.5 transition group-hover:translate-x-0.5" />
          </span>
        </Link>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <Summary
          label="Omzet kamu"
          value={formatRupiah(totalSales)}
          icon={<Banknote className="size-4" />}
          className="col-span-2 sm:col-span-1"
          hint={scopeHint}
        />
        <Summary
          label="Shift selesai"
          value={`${closedShifts.length}`}
          icon={<History className="size-4" />}
          hint={scopeHint}
        />
        <Summary
          label="Transaksi kamu"
          value={`${totalTransactions}`}
          icon={<ReceiptText className="size-4" />}
          hint={scopeHint}
        />
        <Summary
          label="Selisih kas"
          value={`${mismatchCount} shift`}
          icon={<Scale className="size-4" />}
          hint={
            closedShifts.some((shift) => shift.incomplete)
              ? "Ada yang belum diisi"
              : mismatchCount === 0
                ? "Semua kas pas"
                : "Perlu dicek"
          }
        />
      </div>

      {closedShifts.length === 0 ? (
        <EmptyState
          icon={<History className="size-5" />}
          title="Belum ada riwayat shift"
          description="Setelah kamu menutup shift pertama, ringkasannya akan muncul di sini."
          action={
            <Link
              href={activeShift ? "/shift/pos" : "/shift/open"}
              className={buttonClass({ size: "sm" })}
            >
              {activeShift ? "Buka kasir" : "Mulai shift pertama"}
            </Link>
          }
          className="py-14"
        />
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.label}>
              <div className="mb-2.5 flex items-center justify-between">
                <h2 className="text-xs font-bold tracking-[0.1em] text-muted-foreground uppercase">
                  {group.label}
                </h2>
                <span className="text-xs text-muted-foreground">
                  {group.shifts.length} shift
                </span>
              </div>
              <div className="space-y-2.5">
                {group.shifts.map((shift) => {
                  const difference = shift.cashDifference ?? 0;
                  return (
                    <Link
                      key={shift.id}
                      href={`/shifts/${shift.id}`}
                      className="group flex items-center gap-3 rounded-2xl border border-line bg-white p-3 shadow-[0_2px_10px_-8px_rgba(58,38,22,0.3)] transition hover:border-[#d8c5b4] hover:shadow-md sm:p-4"
                    >
                      <div className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl bg-[#f8f1e8]">
                        <span className="font-display text-lg leading-none font-extrabold text-ink">
                          {new Intl.DateTimeFormat("id-ID", {
                            timeZone: "Asia/Jakarta",
                            day: "numeric",
                          }).format(new Date(shift.openedAt))}
                        </span>
                        <span className="mt-0.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                          {new Intl.DateTimeFormat("id-ID", {
                            timeZone: "Asia/Jakarta",
                            month: "short",
                          }).format(new Date(shift.openedAt))}
                        </span>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-ink">
                            {shift.branchName}
                          </p>
                          <Badge
                            tone={
                              difference === 0 && !shift.incomplete
                                ? "success"
                                : "warning"
                            }
                            className="hidden sm:inline-flex"
                          >
                            {shift.incomplete
                              ? "Lupa ditutup"
                              : difference === 0
                                ? "Kas pas"
                                : "Ada selisih"}
                          </Badge>
                          {shift.reopenCount > 0 ? (
                            <ReversalBadge
                              kind="reopened"
                              count={shift.reopenCount}
                              className="px-1.5 py-0.5 text-xs"
                            />
                          ) : null}
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Clock3 className="size-3" />
                            {formatTime(shift.openedAt)}
                            {shift.closedAt
                              ? `–${formatTime(shift.closedAt)}`
                              : ""}
                          </span>
                          <span className="size-0.5 rounded-full bg-[#cdbcaa]" />
                          <span>{shift.totalTransactions} transaksi</span>
                          <span className="size-0.5 rounded-full bg-[#cdbcaa]" />
                          <span>{shift.totalItemsSold} item</span>
                          {shift.memberCount > 1 ? (
                            <span className="basis-full">
                              {shift.staffNames}
                              {shift.incomplete
                                ? ""
                                : ` · omzet kamu ${formatRupiah(shift.ownSales)}`}
                            </span>
                          ) : null}
                        </p>
                      </div>

                      <div className="shrink-0 text-right">
                        <p className="font-display text-base font-extrabold tracking-[-0.01em] text-ink sm:text-lg">
                          {shift.incomplete
                            ? "—"
                            : formatRupiah(shift.totalSales)}
                        </p>
                        <p className="mt-0.5 flex items-center justify-end gap-1 text-xs text-muted-foreground">
                          <Wallet className="size-3" />
                          {shift.incomplete
                            ? "uang belum diisi"
                            : difference === 0
                              ? "kas pas"
                              : `selisih ${formatRupiah(difference)}`}
                        </p>
                      </div>
                      <ChevronRight className="hidden size-4 shrink-0 text-[#bdab9b] transition group-hover:translate-x-0.5 group-hover:text-ink sm:block" />
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}

          <div className="flex items-center justify-center gap-1.5 pb-2 text-xs text-muted-foreground">
            <CalendarDays className="size-4" />
            Menampilkan {closedShifts.length} shift terakhir
          </div>
        </div>
      )}
    </div>
  );
}

function Summary({
  label,
  value,
  icon,
  hint,
  className,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={`card-flat p-3.5 ${className ?? ""}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        <span className="grid size-7 place-items-center rounded-lg bg-[#f8f1e8] text-[#8d7662]">
          {icon}
        </span>
      </div>
      <p className="mt-2 truncate font-display text-lg font-bold tracking-[-0.01em] text-ink sm:text-xl">
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}
