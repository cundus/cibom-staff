import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Cookie,
  QrCode,
  ReceiptText,
  ShieldAlert,
  Store,
  UserRound,
  Wallet,
} from "lucide-react";
import { AttendanceReminder } from "@/components/attendance-reminder";
import { AttendanceTable } from "@/components/attendance-table";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { ChangePaymentMethodDialog } from "@/components/change-payment-method-dialog";
import {
  CompleteShiftDialog,
  ForceCloseShiftDialog,
} from "@/components/force-close-shift-dialog";
import {
  PaymentKindIcon,
  paymentLabel,
  SplitPaymentBreakdown,
} from "@/components/payment-kind-badge";
import { PaymentMethodChangeBadge } from "@/components/payment-method-change-badge";
import { ShiftExpenses } from "@/components/shift-expenses";
import { AllocationAnomalyBadges } from "@/components/allocation-anomaly-badges";
import { ReversalBadge } from "@/components/reversal-badge";
import { calculateExpectedCash } from "@/lib/shift-cash";
import {
  CASH_TO_QRIS_ANOMALY_THRESHOLD,
  paymentKind,
} from "@/lib/payment-method";
import { PrintButton } from "@/components/print-button";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { requireAnyPermission } from "@/lib/auth";
import {
  pageWindow,
  tableHref,
  type RawSearchParams,
} from "@/lib/data-table";
import { parseShiftTxPage } from "@/lib/shift-transactions";
import { hasAnyPermission, hasPermission } from "@/lib/permissions";
import {
  dayOffsetLabel,
  formatDate,
  formatDateTime,
  formatRupiah,
  formatTime,
  shiftDuration,
} from "@/lib/format";
import { getShiftDetail, listShiftAttendance } from "@/queries";
import { isUuid } from "@/lib/validation";
import { ReopenSettlementActions } from "@/app/(app)/admin/persetujuan/setoran/reopen-actions";
import { SettlementReviewActions } from "@/app/(app)/admin/persetujuan/setoran/review-actions";
import { CancelShiftActions } from "./cancel-shift-actions";
import { ReopenShiftActions } from "./reopen-shift-actions";

export const metadata: Metadata = {
  title: "Ringkasan shift",
};

export default async function ShiftDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requireAnyPermission([
    "shift:operate",
    "reports:view",
    "approvals:manage",
    "reversal:manage",
  ]);
  const { id } = await params;
  const query = await searchParams;
  if (!isUuid(id)) notFound();

  const canOperate = hasPermission(
    user.role,
    "shift:operate",
    user.permissions,
  );
  const canViewAllShifts = hasAnyPermission(
    user.role,
    ["reports:view", "approvals:manage", "reversal:manage"],
    user.permissions,
  );
  const canManageApprovals = hasPermission(
    user.role,
    "approvals:manage",
    user.permissions,
  );
  const canManageReversal = hasPermission(
    user.role,
    "reversal:manage",
    user.permissions,
  );
  // Staff penjualan hanya boleh melihat shift yang diikutinya; filter di query.
  const txPage = parseShiftTxPage(query.txPage ?? query.page);
  const shift = await getShiftDetail(
    id,
    canViewAllShifts ? undefined : user.id,
    { txPage },
  );
  if (!shift) notFound();
  const attendance = hasPermission(user.role, "reports:view", user.permissions)
    ? await listShiftAttendance({ shiftId: id })
    : [];
  // Staff hanya boleh mengoreksi transaksi di shift OPEN yang diikutinya (H06).
  const canCorrectOwnTransactions =
    canOperate &&
    shift.status === "OPEN" &&
    shift.members.some((member) => member.id === user.id && member.isActive);
  const isShared = shift.members.length > 1;
  const closedParam = Array.isArray(query.closed)
    ? query.closed[0]
    : query.closed;
  const justClosed = closedParam === "1";
  const isClosed = shift.status === "CLOSED";
  const isCancelled = shift.status === "CANCELLED";
  const difference = shift.cashDifference ?? 0;
  // Selama shift berjalan, staff tidak melihat angka yang bisa dipakai menebak
  // kas seharusnya; hasilnya baru tampil setelah shift ditutup.
  // Shift yang ditutup sistem juga: uangnya belum dihitung.
  const hideMoney =
    (shift.status === "OPEN" || shift.incomplete) && !canViewAllShifts;
  const finalObligation =
    calculateExpectedCash(
      shift.openingCash,
      shift.totals.totalCashSales,
      shift.totals.approvedExpenses,
    ) + shift.totals.disputedQrisSales;
  // Kewajiban setor final dikurangi pengeluaran disetujui & ditambah QRIS bermasalah (AUDIT F01, F03).
  const finalDifference =
    isClosed &&
    shift.closingCash !== null &&
    shift.totals.pendingExpenses === 0 &&
    shift.totals.pendingQrisSales === 0
      ? shift.closingCash - finalObligation
      : null;
  const settlementDifference =
    shift.settlementStatus === "VERIFIED" &&
    shift.actualSettlement !== null &&
    shift.totals.pendingExpenses === 0 &&
    shift.totals.pendingQrisSales === 0
      ? shift.actualSettlement - finalObligation
      : null;
  const backHref = canViewAllShifts ? "/admin/laporan" : "/riwayat";
  const backLabel = canViewAllShifts ? "Kembali ke laporan" : "Riwayat shift";
  const remainingStock = shift.stock.reduce(
    (sum, item) => sum + item.remaining,
    0,
  );
  const initialStock = shift.stock.reduce(
    (sum, item) => sum + item.totalStock,
    0,
  );
  const restockedStock = shift.stock.reduce(
    (sum, item) => sum + item.restockedQty,
    0,
  );
  const physicalStockTotal = shift.stock.reduce(
    (sum, item) => sum + (item.physicalStock ?? 0),
    0,
  );
  const wasteStockTotal = shift.stock.reduce(
    (sum, item) => sum + item.wasteQty,
    0,
  );
  const stockDifferenceTotal = shift.stock.reduce(
    (sum, item) => sum + (item.stockDifference ?? 0),
    0,
  );
  const uncountedStockItems = shift.stock.filter(
    (item) => item.physicalStock === null,
  ).length;
  const txFirst =
    shift.transactionTotalCount === 0
      ? 0
      : (shift.txPage - 1) * shift.txPageSize + 1;
  const txLast =
    shift.transactionTotalCount === 0
      ? 0
      : txFirst + shift.transactions.length - 1;
  const txPageHref = (page: number) =>
    tableHref(`/shifts/${shift.id}`, query, {
      txPage: page > 1 ? page : null,
      page: null,
    });

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="no-print flex items-center justify-between">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
        >
          <ArrowLeft className="size-3.5" />
          {backLabel}
        </Link>
        <PrintButton />
      </div>

      {canOperate ? <AttendanceReminder staffId={user.id} /> : null}

      {justClosed && isClosed ? (
        <div className="flex items-start gap-3 rounded-2xl border border-leaf/15 bg-leaf-soft px-4 py-3.5">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-leaf" />
          <div>
            <p className="text-sm font-bold text-leaf">
              {shift.closedByName
                ? `Shift sudah ditutup oleh ${shift.closedByName}`
                : "Shift berhasil ditutup!"}
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-[#4f7d67]">
              Semua transaksi dan hitungan kas sudah tersimpan. Ringkasan ini
              bisa dicetak atau dilihat lagi kapan saja.
            </p>
          </div>
        </div>
      ) : null}

      {justClosed && isClosed && !shift.incomplete ? (
        <section
          className={`rounded-2xl border px-4 py-4 sm:px-5 ${
            difference === 0
              ? "border-leaf/15 bg-leaf-soft text-leaf"
              : difference > 0
                ? "border-sun/30 bg-sun-soft text-[#81631b]"
                : "border-berry/15 bg-berry-soft text-berry"
          }`}
        >
          <p className="text-sm font-bold">Hasil hitungan kas</p>
          <p className="mt-1 font-display text-2xl font-extrabold">
            {difference === 0
              ? "Uang cocok"
              : difference > 0
                ? `Uang lebih ${formatRupiah(difference)}`
                : `Uang kurang ${formatRupiah(-difference)}`}
          </p>
          <p className="mt-1.5 text-sm leading-relaxed">
            Kamu menulis {formatRupiah(shift.closingCash ?? 0)}, seharusnya{" "}
            {formatRupiah(shift.expectedCash ?? 0)}. Jumlah ini sudah terkunci.
            {difference === 0 ? "" : " Bila ada yang keliru, hubungi admin."}
          </p>
        </section>
      ) : null}

      {shift.autoClosedAt ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-sun/40 bg-sun-soft px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-bold text-ink">
              Shift lupa ditutup, ditutup sistem jam 02.00
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-[#81631b]">
              {shift.incomplete
                ? canManageApprovals
                  ? "Uang tunai dan sisa barang belum diisi. Hitung bersama staff, lalu lengkapi di sini."
                  : "Uang tunai dan sisa barang belum diisi. Serahkan uang dan barangnya ke admin untuk dihitung."
                : `Dilengkapi ${shift.completedByName ?? "admin"}${shift.completedAt ? ` pada ${formatDateTime(shift.completedAt)}` : ""}.`}
            </p>
          </div>
          {shift.incomplete && canManageApprovals ? (
            <CompleteShiftDialog
              shiftId={shift.id}
              staffName={shift.staffNames}
              expectedCash={shift.expectedCash ?? 0}
              stock={shift.stock.map(({ id, productName, remaining }) => ({
                id,
                productName,
                remaining,
              }))}
            />
          ) : null}
        </div>
      ) : null}

      {shift.forceClosedAt ? (
        <div className="flex items-start gap-3 rounded-2xl border border-berry/15 bg-berry-soft px-4 py-3.5">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-berry" />
          <div>
            <p className="text-sm font-bold text-berry">
              Shift ditutup paksa
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-berry">
              Ditutup oleh {shift.forceClosedByName ?? "admin"} pada{" "}
              {formatDateTime(shift.forceClosedAt)}.
              {shift.forceCloseReason
                ? ` Alasan: ${shift.forceCloseReason}`
                : ""}
            </p>
          </div>
        </div>
      ) : null}

      {shift.isFallbackAllocation ? (
        <div className="flex items-start gap-3 rounded-2xl border border-berry/15 bg-berry-soft px-4 py-3.5">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-berry" />
          <div>
            <p className="text-sm font-bold text-berry">Tanpa Alokasi Admin</p>
            <p className="mt-0.5 text-sm leading-relaxed text-berry">
              Shift ini dibuka manual dalam mode darurat. Stok awal diisi staff,
              bukan dari paket alokasi admin.
            </p>
          </div>
        </div>
      ) : null}

      {shift.cashToQrisChangeCount > CASH_TO_QRIS_ANOMALY_THRESHOLD ? (
        <div className="flex items-start gap-3 rounded-2xl border border-berry/20 bg-berry-soft px-4 py-3.5">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-berry" />
          <div>
            <p className="text-sm font-bold text-berry">
              Anomali perubahan metode bayar
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-berry">
              Ada {shift.cashToQrisChangeCount} transaksi yang uang tunainya
              dikurangi staff lewat ubah metode bayar (Tunai ke QRIS/campur) di
              shift ini (batas wajar{" "}
              {CASH_TO_QRIS_ANOMALY_THRESHOLD}). Periksa alasan dan bukti
              QRIS-nya sebelum memverifikasi setoran.
            </p>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={isCancelled ? "danger" : isClosed ? "success" : "warning"}
              dot
            >
              {isCancelled
                ? "Shift dibatalkan"
                : isClosed
                  ? "Shift selesai"
                  : "Shift berjalan"}
            </Badge>
            <AllocationAnomalyBadges
              isFallbackAllocation={shift.isFallbackAllocation}
              handoverUnconfirmed={shift.handoverUnconfirmed}
              allocationStatus={shift.allocationStatus}
              allocationHasDiscrepancy={shift.allocationHasDiscrepancy}
              cashToQrisChangeCount={shift.cashToQrisChangeCount}
            />
            {isClosed || isCancelled ? (
              <span className="text-sm text-muted-foreground">
                {formatDateTime(
                  shift.closedAt ?? shift.cancelledAt ?? shift.openedAt,
                  {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  },
                )}
              </span>
            ) : null}
          </div>
          <h1 className="mt-2 font-display text-[clamp(1.8rem,5vw,2.4rem)] leading-tight font-extrabold tracking-[-0.03em] text-ink">
            Ringkasan shift
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Store className="size-3.5 text-brand" />
              {shift.branch.name}
            </span>
            <span className="size-1 rounded-full bg-[#cdbcaa]" />
            <span className="flex items-center gap-1.5">
              <UserRound className="size-3.5" />
              {shift.staffNames}
            </span>
            <span className="size-1 rounded-full bg-[#cdbcaa]" />
            <span>{shift.transactionTotalCount} transaksi</span>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2">
          {canOperate && !isClosed && !isCancelled ? (
            <>
              <Link
                href="/shift/pos"
                className={buttonClass({
                  variant: "secondary",
                  size: "sm",
                  className: "min-h-11 sm:min-h-9",
                })}
              >
                Lanjut jualan
              </Link>
              <Link
                href="/shift/close"
                className={buttonClass({
                  variant: "dark",
                  size: "sm",
                  className: "min-h-11 sm:min-h-9",
                })}
              >
                Tutup shift
              </Link>
            </>
          ) : null}
          {canOperate && isClosed ? (
            <Link
              href="/shift/open"
              className={buttonClass({
                variant: "primary",
                size: "sm",
                className: "min-h-11 sm:min-h-9",
              })}
            >
              Buka shift baru
              <ArrowRight className="size-3.5" />
            </Link>
          ) : null}
          {canManageReversal && isClosed && shift.settlementStatus === "PENDING" ? (
            <ReopenShiftActions
              shiftId={shift.id}
              staffName={shift.staffNames}
              closingCash={shift.closingCash}
            />
          ) : null}
          {canManageReversal &&
          !isClosed &&
          !isCancelled &&
          shift.transactionTotalCount === 0 &&
          shift.expenses.length === 0 ? (
            <CancelShiftActions
              shiftId={shift.id}
              staffName={shift.staffNames}
            />
          ) : null}
          {canManageReversal && shift.status === "OPEN" ? (
            <ForceCloseShiftDialog
              shiftId={shift.id}
              staffName={shift.staffNames}
              expectedCash={shift.expectedCash ?? 0}
              stock={shift.stock.map(({ id, productName, remaining }) => ({
                id,
                productName,
                remaining,
              }))}
            />
          ) : null}
        </div>
      </div>

      {attendance.some((person) => person.in || person.out) ? (
        <section className="card overflow-hidden">
          <h2 className="border-b border-line/80 px-4 py-3.5 font-display text-base font-bold text-ink sm:px-5">
            Absen
          </h2>
          <AttendanceTable
            people={attendance}
            canSetPoint={hasPermission(
              user.role,
              "master:manage",
              user.permissions,
            )}
          />
        </section>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
        <div className="space-y-4">
          <section className="relative overflow-hidden rounded-[26px] bg-espresso p-5 text-white sm:p-6">
            <div className="pointer-events-none absolute -top-20 -right-14 size-64 rounded-full bg-brand/25 blur-3xl" />
            <div className="pointer-events-none absolute -bottom-28 left-1/4 size-56 rounded-full bg-sun/10 blur-3xl" />
            <div className="dotted-light pointer-events-none absolute inset-0 opacity-20" />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold tracking-[0.1em] text-white/40 uppercase">
                  Total omzet
                </p>
                <span className="flex items-center gap-1.5 text-xs text-white/40">
                  <Clock3 className="size-3" />
                  {formatTime(shift.openedAt)} —{" "}
                  {shift.closedAt ? formatTime(shift.closedAt) : "sekarang"}
                </span>
              </div>
              {hideMoney ? (
                <p className="mt-2 text-sm leading-relaxed text-white/70">
                  Omzet dan hitungan kas tampil setelah{" "}
                  {shift.incomplete
                    ? "admin mengisi uang tunainya."
                    : "shift ditutup."}
                </p>
              ) : (
                <p className="mt-2 font-display text-[clamp(2.4rem,6vw,3.4rem)] leading-none font-extrabold tracking-[-0.035em]">
                  {formatRupiah(shift.totals.totalSales)}
                </p>
              )}
              <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                  <p className="text-xs text-white/40">Transaksi</p>
                  <p className="mt-0.5 text-sm font-bold">
                    {shift.totals.totalTransactions}×
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                  <p className="text-xs text-white/40">Item terjual</p>
                  <p className="mt-0.5 text-sm font-bold">
                    {shift.totals.totalItemsSold}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                  <p className="text-xs text-white/40">Tunai</p>
                  <p className="mt-0.5 truncate text-sm font-bold">
                    {hideMoney ? "—" : formatRupiah(shift.totals.totalCashSales)}
                  </p>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2.5">
                  <p className="text-xs text-white/40">QRIS</p>
                  <p className="mt-0.5 truncate text-sm font-bold">
                    {hideMoney ? "—" : formatRupiah(shift.totals.totalQrisSales)}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-white/35">
                <span className="flex items-center gap-1">
                  <CalendarClock className="size-3" />
                  Durasi {shiftDuration(shift.openedAt, shift.closedAt)}
                </span>
                <span>Dibuka {formatDateTime(shift.openedAt)}</span>
                {shift.closedAt ? (
                  <span>Ditutup {formatDateTime(shift.closedAt)}</span>
                ) : null}
              </div>
            </div>
          </section>

          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
            <MiniStat
              label="Omzet"
              value={hideMoney ? "—" : formatRupiah(shift.totals.totalSales)}
              icon={<ReceiptText className="size-3.5" />}
            />
            <MiniStat
              label="Transaksi"
              value={`${shift.totals.totalTransactions}`}
              icon={<ReceiptText className="size-3.5" />}
            />
            <MiniStat
              label="Item terjual"
              value={`${shift.totals.totalItemsSold}`}
              icon={<Cookie className="size-3.5" />}
            />
            <MiniStat
              label="Selisih kas"
              value={
                shift.incomplete
                  ? "Belum diisi"
                  : isClosed
                    ? formatRupiah(difference)
                    : "—"
              }
              icon={<Wallet className="size-3.5" />}
              tone={
                !isClosed || shift.incomplete ? "neutral" : difference === 0 ? "success" : "danger"
              }
            />
          </section>

          {isShared ? (
            <section className="card overflow-hidden">
              <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
                <h2 className="font-display text-base font-bold text-ink">
                  Penjualan per orang
                </h2>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  Jumlahnya sama dengan total omzet shift. Uang di satu laci,
                  jadi selisih kas ditanggung bersama
                  {shift.members.some((member) => member.isTraining)
                    ? ", kecuali yang training"
                    : ""}
                  .
                </p>
              </div>
              <div className="divide-y divide-line/70">
                {shift.members.map((member) => (
                  <div
                    key={member.id}
                    className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={member.name} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">
                          {member.name}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {member.isTraining ? "Training · " : ""}
                          {member.isOpener
                            ? "Membuka shift"
                            : `Gabung ${formatTime(member.joinedAt)}`}
                          {member.leftAt
                            ? ` · keluar ${formatTime(member.leftAt)}`
                            : ""}{" "}
                          · {member.totalTransactions} transaksi
                        </p>
                      </div>
                    </div>
                    {hideMoney ? null : (
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-bold text-ink">
                          {formatRupiah(member.totalSales)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Tunai {formatRupiah(member.totalCashSales)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          QRIS {formatRupiah(member.totalQrisSales)}
                        </p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
              <div>
                <h2 className="font-display text-base font-bold text-ink">
                  Daftar transaksi
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {shift.transactionTotalCount} transaksi di shift ini
                </p>
              </div>
              <Badge tone="neutral">{shift.totals.totalItemsSold} item</Badge>
            </div>

            {shift.transactions.length > 0 ? (
              <>
                <div className="divide-y divide-line/70">
                {shift.transactions.map((transaction) => (
                  <div
                    key={transaction.id}
                    className="px-4 py-3.5 sm:px-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                          {formatTime(transaction.createdAt)}
                          <span className="text-xs font-normal text-muted-foreground">
                            {transaction.invoiceNumber}
                            {isShared ? ` · ${transaction.staffName}` : ""}
                          </span>
                          {transaction.paymentMethod === "QRIS" ? (
                            <span className="text-xs font-normal text-muted-foreground">
                              · {transaction.qrisReference ? `Ref ${transaction.qrisReference}` : "Tanpa ref"}
                            </span>
                          ) : null}
                          <PaymentMethodChangeBadge
                            originalPaymentMethod={
                              transaction.originalPaymentMethod
                            }
                            paymentMethod={transaction.paymentMethod}
                            splitCashAmount={transaction.splitCashAmount}
                            changedFrom={transaction.paymentMethodChangedFrom}
                            changedAt={transaction.paymentMethodChangedAt}
                            reason={transaction.paymentMethodChangeReason}
                            changeCount={transaction.paymentMethodChangeCount}
                          />
                          {transaction.status === "VOID" ? (
                            <ReversalBadge
                              kind="cancelled"
                              className="px-1.5 py-0.5 text-xs"
                            />
                          ) : null}
                        </p>
                        {canCorrectOwnTransactions &&
                        transaction.status === "COMPLETED" ? (
                          <ChangePaymentMethodDialog
                            shiftId={shift.id}
                            transaction={transaction}
                            className="mt-1.5 inline-flex"
                          />
                        ) : null}
                        {transaction.qrisPhotoKey ? (
                          <ProofThumbnail
                            photoKey={transaction.qrisPhotoKey}
                            label="Foto bukti QRIS"
                            className="mt-1.5"
                          />
                        ) : null}
                        <div className="mt-1.5 space-y-1">
                          {transaction.items.map((item, index) => (
                            <div
                              key={`${transaction.id}-${index}`}
                              className="flex items-baseline justify-between gap-3 text-sm"
                            >
                              <span className="text-[#6f5b4c]">
                                {item.productName}{" "}
                                <span className="text-muted-foreground">
                                  ×{item.quantity}
                                </span>
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {formatRupiah(item.subtotal)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <p
                          className={`text-sm font-bold ${
                            transaction.status === "VOID"
                              ? "text-muted-foreground line-through"
                              : "text-ink"
                          }`}
                        >
                          {formatRupiah(transaction.total)}
                        </p>
                        <span
                          className={`mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-xs font-bold ${
                            transaction.paymentMethod === "CASH"
                              ? "bg-leaf-soft text-leaf"
                              : "bg-sky-50 text-sky-700"
                          }`}
                        >
                          <PaymentKindIcon
                            kind={paymentKind(transaction)}
                            className="size-2.5"
                          />
                          {paymentLabel(transaction)}
                        </span>
                      </div>
                    </div>
                    <SplitPaymentBreakdown
                      payment={transaction}
                      className="mt-1 block text-right text-xs text-muted-foreground"
                    />
                    {transaction.paymentMethod === "CASH" &&
                    transaction.changeAmount > 0 ? (
                      <p className="mt-1 text-right text-xs text-muted-foreground">
                        Diterima {formatRupiah(transaction.cashReceived)} · kembali{" "}
                        {formatRupiah(transaction.changeAmount)}
                      </p>
                    ) : null}
                    {transaction.status === "VOID" && transaction.voidReason ? (
                      <p className="mt-1 text-right text-xs text-berry">
                        Dibatalkan: {transaction.voidReason}
                      </p>
                    ) : null}
                  </div>
                ))}
                </div>

                <div className="print:hidden flex flex-col gap-2 border-t border-line/80 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                  <p className="text-xs text-muted-foreground">
                    Menampilkan {txFirst}–{txLast} dari{" "}
                    {shift.transactionTotalCount} transaksi
                  </p>
                  {shift.txTotalPages > 1 ? (
                    <Pagination className="mx-0 w-auto justify-start sm:justify-end">
                      <PaginationContent className="flex-wrap">
                        {shift.txPage > 1 ? (
                          <PaginationItem>
                            <PaginationPrevious
                              href={txPageHref(shift.txPage - 1)}
                              text="Sebelumnya"
                            />
                          </PaginationItem>
                        ) : null}
                        {pageWindow(shift.txPage, shift.txTotalPages).map(
                          (page, index) =>
                            page === "…" ? (
                              <PaginationItem key={`gap-${index}`}>
                                <PaginationEllipsis />
                              </PaginationItem>
                            ) : (
                              <PaginationItem key={page}>
                                <PaginationLink
                                  href={txPageHref(page)}
                                  isActive={page === shift.txPage}
                                >
                                  {page}
                                </PaginationLink>
                              </PaginationItem>
                            ),
                        )}
                        {shift.txPage < shift.txTotalPages ? (
                          <PaginationItem>
                            <PaginationNext
                              href={txPageHref(shift.txPage + 1)}
                              text="Berikutnya"
                            />
                          </PaginationItem>
                        ) : null}
                      </PaginationContent>
                    </Pagination>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="p-4 sm:p-5">
                <EmptyState
                  icon={<ReceiptText className="size-5" />}
                  title="Belum ada transaksi"
                  description="Shift ini belum memiliki transaksi yang tercatat."
                />
              </div>
            )}
          </section>
        </div>

        <div className="space-y-4">
          <ShiftExpenses expenses={shift.expenses} showCreator={isShared} />
          <section className="card p-4 sm:p-5">
            <h2 className="font-display text-base font-bold text-ink">
              Rekonsiliasi kas
            </h2>
            <div className="mt-3.5 space-y-3">
              {shift.openingCash > 0 ? (
                <Row
                  label="Modal awal"
                  value={formatRupiah(shift.openingCash)}
                  icon={<Wallet className="size-3.5" />}
                />
              ) : null}
              {hideMoney ? null : (
                <Row
                  label="Penjualan tunai"
                  value={`+ ${formatRupiah(shift.totals.totalCashSales)}`}
                  icon={<Banknote className="size-3.5" />}
                />
              )}
              <Row label="Pengeluaran tunai" value={`− ${formatRupiah(shift.totals.totalExpenses)}`} icon={<Wallet className="size-3.5" />} />
              {shift.totals.pendingExpenses > 0 ? (
                <p className="rounded-xl bg-sun-soft px-3 py-2 text-sm text-[#8a6107]">
                  {formatRupiah(shift.totals.pendingExpenses)} pengeluaran menunggu persetujuan.
                </p>
              ) : null}
              {hideMoney ? null : (
                <div className="flex items-center justify-between border-t border-dashed border-line pt-3">
                  <span className="text-sm font-semibold text-ink">
                    Kas seharusnya
                  </span>
                  <span className="font-display text-base font-bold text-ink">
                    {formatRupiah(shift.expectedCash ?? 0)}
                  </span>
                </div>
              )}
              {shift.incomplete ? (
                <div className="rounded-xl bg-sun-soft px-3 py-2.5 text-sm leading-relaxed text-[#81631b]">
                  Uang fisik belum diisi karena shift ditutup sistem. Ini bukan
                  kas kurang.
                </div>
              ) : isClosed ? (
                <>
                  <Row
                    label="Uang fisik dihitung"
                    value={formatRupiah(shift.closingCash ?? 0)}
                    icon={<Wallet className="size-3.5" />}
                  />
                  <div
                    className={`flex items-center justify-between rounded-xl px-3 py-2.5 ${
                      difference === 0
                        ? "bg-leaf-soft"
                        : difference > 0
                          ? "bg-sun-soft"
                          : "bg-berry-soft"
                    }`}
                  >
                    <span
                      className={`text-sm font-semibold ${
                        difference === 0
                          ? "text-leaf"
                          : difference > 0
                            ? "text-[#81631b]"
                            : "text-berry"
                      }`}
                    >
                      {difference === 0
                        ? "Kas sesuai"
                        : difference > 0
                          ? "Kas lebih"
                          : "Kas kurang"}
                    </span>
                    <span
                      className={`font-display text-base font-extrabold ${
                        difference === 0
                          ? "text-leaf"
                          : difference > 0
                            ? "text-[#81631b]"
                            : "text-berry"
                      }`}
                    >
                      {formatRupiah(difference)}
                    </span>
                  </div>
                  {finalDifference !== null && finalDifference !== difference ? (
                    <p className="rounded-xl bg-berry-soft px-3 py-2 text-sm leading-relaxed text-berry">
                      Ada pengeluaran yang ditolak atau QRIS bermasalah. Selisih
                      terhadap kewajiban setor final:{" "}
                      <span className="font-bold">{formatRupiah(finalDifference)}</span>.
                    </p>
                  ) : null}
                  <div className="rounded-xl border border-line/80 bg-[#fffaf3] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-ink">Setoran aktual</span>
                      <Badge
                        tone={shift.settlementStatus === "VERIFIED" ? "success" : "warning"}
                        className="px-1.5 py-0.5 text-xs"
                      >
                        {shift.settlementStatus === "VERIFIED"
                          ? "Terverifikasi"
                          : "Menunggu serah-terima"}
                      </Badge>
                    </div>
                    {shift.settlementReopenCount > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs leading-relaxed text-[#8a6107]">
                        <ReversalBadge
                          kind={
                            shift.settlementStatus === "VERIFIED"
                              ? "reopened"
                              : "awaiting-review"
                          }
                          count={shift.settlementReopenCount}
                          className="px-1.5 py-0.5 text-xs"
                        />
                        {shift.settlementReopenReason ? (
                          <span>{shift.settlementReopenReason}</span>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Kewajiban setor final</span>
                      <span className="font-semibold text-ink">
                        {formatRupiah(finalObligation)}
                      </span>
                    </div>
                    {shift.settlementStatus === "VERIFIED" ? (
                      <>
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="text-muted-foreground">Tanggal shift</span>
                          <span className="font-semibold text-ink">
                            {formatDate(shift.openedAt)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="text-muted-foreground">Uang diterima</span>
                          <span className="flex flex-wrap items-center justify-end gap-1.5 font-semibold text-ink">
                            {shift.settlementReceivedDate
                              ? formatDate(shift.settlementReceivedDate)
                              : "—"}
                            {shift.settlementReceivedDate ? (
                              <Badge
                                tone={
                                  dayOffsetLabel(
                                    shift.openedAt,
                                    shift.settlementReceivedDate,
                                  ) === "Hari yang sama"
                                    ? "neutral"
                                    : "warning"
                                }
                                className="px-1.5 py-0.5 text-xs"
                              >
                                {dayOffsetLabel(
                                  shift.openedAt,
                                  shift.settlementReceivedDate,
                                )}
                              </Badge>
                            ) : null}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-sm">
                          <span className="text-muted-foreground">Diterima admin</span>
                          <span className="font-bold text-ink">
                            {formatRupiah(shift.actualSettlement ?? 0)}
                          </span>
                        </div>
                        {settlementDifference !== null ? (
                          <div className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">Selisih setoran</span>
                            <span
                              className={`font-bold ${
                                settlementDifference === 0 ? "text-leaf" : "text-berry"
                              }`}
                            >
                              {formatRupiah(settlementDifference)}
                            </span>
                          </div>
                        ) : null}
                        {shift.settlementNote ? (
                          <p className="text-xs text-muted-foreground italic">
                            “{shift.settlementNote}”
                            {shift.settlerName ? ` · ${shift.settlerName}` : ""}
                          </p>
                        ) : null}
                        {canManageReversal ? (
                          <div className="no-print border-t border-dashed border-line pt-2">
                            <ReopenSettlementActions
                              shiftId={shift.id}
                              staffName={shift.staffNames}
                              actualSettlement={shift.actualSettlement ?? 0}
                              finalObligation={finalObligation}
                            />
                          </div>
                        ) : null}
                      </>
                    ) : canManageApprovals ? (
                      <div className="no-print flex items-center justify-between border-t border-dashed border-line pt-2">
                        <span className="text-xs text-muted-foreground">
                          Verifikasi penerimaan kas:
                        </span>
                        <SettlementReviewActions
                          shiftId={shift.id}
                          staffName={shift.staffNames}
                          branchName={shift.branch.name}
                          openedAt={shift.openedAt}
                          closingCash={shift.closingCash ?? 0}
                          finalObligation={finalObligation}
                          pendingExpenses={shift.totals.pendingExpenses}
                          pendingQrisSales={shift.totals.pendingQrisSales}
                          stockSummary={{
                            restockedQty: restockedStock,
                            physicalStockQty: physicalStockTotal,
                            wasteQty: wasteStockTotal,
                            expectedRemainingQty: initialStock - shift.totals.totalItemsSold,
                            stockDifferenceQty: stockDifferenceTotal,
                            uncountedStockItems,
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                </>
              ) : isCancelled ? (
                <div className="rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                  Shift dibatalkan sebelum ada transaksi atau setoran.
                  {shift.cancelReason ? ` Alasan: ${shift.cancelReason}` : ""}
                </div>
              ) : (
                <div className="rounded-xl bg-sun-soft px-3 py-2.5 text-sm leading-relaxed text-[#81631b]">
                  Uang fisik belum dihitung. Lakukan saat menutup shift.
                </div>
              )}
              {hideMoney ? null : (
                <Row
                  label="Penjualan QRIS"
                  value={formatRupiah(shift.totals.totalQrisSales)}
                  icon={<QrCode className="size-3.5" />}
                  muted
                />
              )}
            </div>

            {shift.notes ? (
              <div className="mt-3 rounded-xl bg-[#f8f1e8] px-3 py-2.5">
                <p className="text-xs font-bold tracking-wide text-muted-foreground uppercase">
                  Catatan staff
                </p>
                <p className="mt-1 text-sm leading-relaxed text-[#6f5b4c]">
                  {shift.notes}
                </p>
              </div>
            ) : null}
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between border-b border-line/80 px-4 py-3">
              <h2 className="font-display text-base font-bold text-ink">
                Rekap stok
              </h2>
              <span className="text-xs text-muted-foreground">
                {remainingStock} dari {initialStock} sisa
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 border-b border-line/70 bg-[#fffaf3] px-4 py-2 text-xs text-muted-foreground">
              <span className="font-semibold text-ink">
                Restock +{restockedStock}
              </span>
              <span>·</span>
              <span>Retur {physicalStockTotal}</span>
              <span>·</span>
              <span>Waste {wasteStockTotal}</span>
              {shift.incomplete ? (
                <>
                  <span>·</span>
                  <span className="font-semibold text-[#8a6107]">
                    Belum dihitung
                  </span>
                </>
              ) : uncountedStockItems === 0 ? (
                <>
                  <span>·</span>
                  <span
                    className={
                      stockDifferenceTotal === 0
                        ? "font-semibold text-leaf"
                        : "font-semibold text-berry"
                    }
                  >
                    Selisih {stockDifferenceTotal > 0 ? "+" : ""}
                    {stockDifferenceTotal}
                  </span>
                </>
              ) : null}
            </div>
            <div className="max-h-[300px] divide-y divide-line/70 overflow-y-auto">
              {shift.stock.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">
                      {item.productName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {formatRupiah(item.unitPrice)} · {item.openingStock} awal
                      {item.restockedQty > 0
                        ? ` + ${item.restockedQty} restock`
                        : ""}{" "}
                      · {item.soldQty} terjual
                      {item.physicalStock !== null
                        ? ` · retur ${item.physicalStock}${item.wasteQty > 0 ? ` · waste ${item.wasteQty}` : ""}`
                        : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`inline-flex rounded-full px-2 py-1 text-xs font-bold ${
                        item.remaining === 0
                          ? "bg-berry-soft text-berry"
                          : "bg-[#f5ede4] text-[#816b59]"
                      }`}
                    >
                      {item.remaining === 0 ? "Habis" : `${item.remaining} sisa`}
                    </span>
                    {item.stockDifference !== null && item.stockDifference !== 0 ? (
                      <p className="mt-0.5 text-xs font-semibold text-berry">
                        Selisih fisik {item.stockDifference > 0 ? `+${item.stockDifference}` : item.stockDifference}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="card p-4 sm:p-5">
            <h2 className="font-display text-base font-bold text-ink">
              Info shift
            </h2>
            {shift.members.map((member) => (
              <div key={member.id} className="mt-3 flex items-center gap-2.5">
                <Avatar name={member.name} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {member.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    @{member.username}
                  </p>
                </div>
              </div>
            ))}
            <div className="mt-3 space-y-2 border-t border-dashed border-line pt-3 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Cabang</span>
                <span className="text-right font-semibold text-ink">
                  {shift.branch.name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Dibuka</span>
                <span className="text-right font-semibold text-ink">
                  {formatDateTime(shift.openedAt)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Ditutup</span>
                <span className="text-right font-semibold text-ink">
                  {shift.closedAt ? formatDateTime(shift.closedAt) : "—"}
                </span>
              </div>
              {isClosed && shift.closedByName ? (
                <div className="flex justify-between gap-2">
                  <span className="text-muted-foreground">Ditutup oleh</span>
                  <span className="text-right font-semibold text-ink">
                    {shift.closedByName}
                  </span>
                </div>
              ) : null}
              <div className="flex justify-between gap-2">
                <span className="text-muted-foreground">Produk tersisa</span>
                <span className="text-right font-semibold text-ink">
                  {remainingStock} pcs
                </span>
              </div>
              {shift.reopenCount > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-sun-soft px-2.5 py-2 text-xs leading-relaxed text-[#8a6107]">
                  <ReversalBadge
                    kind="reopened"
                    count={shift.reopenCount}
                    className="px-1.5 py-0.5 text-xs"
                  />
                  {shift.reopenReason ? <span>{shift.reopenReason}</span> : null}
                </div>
              ) : null}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone?: "neutral" | "success" | "danger";
}) {
  return (
    <div className="card-flat p-3">
      <div className="flex items-center gap-1.5 text-muted-foreground">
        {icon}
        <p className="text-xs font-semibold">{label}</p>
      </div>
      <p
        className={`mt-1.5 truncate font-display text-base font-bold ${
          tone === "success"
            ? "text-leaf"
            : tone === "danger"
              ? "text-berry"
              : "text-ink"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function Row({
  label,
  value,
  icon,
  muted,
}: {
  label: string;
  value: string;
  icon?: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="flex items-center gap-2 text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className={`font-semibold ${muted ? "text-muted-foreground" : "text-ink"}`}>
        {value}
      </span>
    </div>
  );
}
