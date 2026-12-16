import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Ban,
  CalendarClock,
  Store,
  StickyNote,
} from "lucide-react";
import { PrintButton } from "@/components/print-button";
import { PaymentKindIcon, paymentLabel } from "@/components/payment-kind-badge";
import { PaymentMethodChangeBadge } from "@/components/payment-method-change-badge";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { ReversalBadge } from "@/components/reversal-badge";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { tableHref, type RawSearchParams } from "@/lib/data-table";
import {
  formatDate,
  formatDateTime,
  formatRupiah,
  formatTime,
} from "@/lib/format";
import { isUuid } from "@/lib/validation";
import {
  lastPaymentMethodChangeDirection,
  nonCashPartOf,
  paymentKind,
} from "@/lib/payment-method";
import { getTransactionDetail } from "@/queries";
import { QRIS_STATUS_LABELS } from "@/services/reports";
import { ReopenQrisReviewActions } from "@/app/(app)/admin/persetujuan/qris/reopen-actions";
import { QrisReviewActions } from "@/app/(app)/admin/persetujuan/qris/review-actions";
import { VoidSaleActions } from "./void-sale-actions";

export const metadata: Metadata = {
  title: "Detail transaksi · Laporan",
};

const LIST_PATHNAME = "/admin/laporan/transaksi";

export default async function ReportTransactionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<RawSearchParams>;
}) {
  const user = await requirePermission("reports:view");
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
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const [trx, query] = await Promise.all([getTransactionDetail(id), searchParams]);
  if (!trx) notFound();

  // Kembali ke daftar dengan filter, pencarian, dan halaman yang sama.
  const backHref = tableHref(LIST_PATHNAME, query, {});
  const isCash = trx.paymentMethod === "CASH";
  const kind = paymentKind(trx);
  const nonCashAmount = nonCashPartOf(trx);

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="no-print flex items-center justify-between gap-2">
        <Link
          href={backHref}
          className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
        >
          <ArrowLeft className="size-3.5" />
          Daftar transaksi
        </Link>
        <div className="flex items-center gap-2">
          {canManageReversal &&
          trx.status === "COMPLETED" &&
          trx.shiftStatus === "OPEN" ? (
            <VoidSaleActions
              transactionId={trx.id}
              invoiceNumber={trx.invoiceNumber}
              total={trx.total}
            />
          ) : null}
          <PrintButton label="Cetak struk" />
        </div>
      </div>

      <div>
        <p className="mb-1 text-xs font-bold tracking-[0.14em] text-brand uppercase">
          Laporan penjualan · Transaksi
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-[clamp(1.5rem,4vw,2.1rem)] leading-tight font-bold tracking-[-0.025em] break-all text-ink">
            {trx.invoiceNumber}
          </h1>
          <Badge tone={isCash ? "neutral" : "success"}>
            <PaymentKindIcon kind={kind} className="size-3" />
            {paymentLabel(trx)}
          </Badge>
          <PaymentMethodChangeBadge
            originalPaymentMethod={trx.originalPaymentMethod}
            paymentMethod={trx.paymentMethod}
            splitCashAmount={trx.splitCashAmount}
            changedFrom={trx.paymentMethodChangedFrom}
            changedAt={trx.paymentMethodChangedAt}
            reason={trx.paymentMethodChangeReason}
            changeCount={trx.paymentMethodChangeCount}
          />
          {trx.status === "VOID" ? (
            <ReversalBadge kind="cancelled" />
          ) : null}
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {formatDate(trx.createdAt, {
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          })}{" "}
          · {formatTime(trx.createdAt)}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr] lg:items-start">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
            <h2 className="font-display text-base font-bold text-ink">
              Rincian belanja
            </h2>
            <Badge tone="neutral">{trx.itemCount} item</Badge>
          </div>

          <div className="divide-y divide-line/70">
            {trx.items.map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    {item.productName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.quantity} × {formatRupiah(item.unitPrice)}
                    <span className="mx-1.5">·</span>
                    {item.category}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-semibold text-ink">
                  {formatRupiah(item.subtotal)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-2 border-t border-dashed border-line bg-[#fffaf3] px-4 py-4 sm:px-5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-ink">Total</span>
              <span className="font-display text-xl font-extrabold tracking-[-0.02em] text-ink">
                {formatRupiah(trx.total)}
              </span>
            </div>
            {isCash ? (
              <>
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Uang diterima</span>
                  <span>{formatRupiah(trx.cashReceived)}</span>
                </div>
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>Kembalian</span>
                  <span>{formatRupiah(trx.changeAmount)}</span>
                </div>
              </>
            ) : (
              <div className="space-y-1.5 text-sm">
                {kind === "SPLIT" ? (
                  <>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Dibayar tunai</span>
                      <span className="font-semibold text-ink">
                        {formatRupiah(trx.splitCashAmount)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-muted-foreground">
                      <span>Dibayar {trx.paymentMethodName ?? "QRIS"}</span>
                      <span className="font-semibold text-ink">
                        {formatRupiah(nonCashAmount)}
                      </span>
                    </div>
                  </>
                ) : null}
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Referensi QRIS</span>
                  <span className="font-semibold text-ink">
                    {trx.qrisReference ?? "Belum diisi"}
                  </span>
                </div>
                {trx.qrisPhotoKey ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Foto bukti QRIS</span>
                    <ProofThumbnail
                      photoKey={trx.qrisPhotoKey}
                      label="Foto bukti QRIS"
                    />
                  </div>
                ) : null}
                {trx.qrisStatus ? (
                  <div className="flex items-center justify-between text-muted-foreground">
                    <span>Status rekonsiliasi</span>
                    <Badge
                      tone={
                        trx.qrisStatus === "VERIFIED"
                          ? "success"
                          : trx.qrisStatus === "DISPUTED"
                            ? "danger"
                            : "warning"
                      }
                      className="px-1.5 py-0.5 text-xs"
                    >
                      {QRIS_STATUS_LABELS[trx.qrisStatus]}
                    </Badge>
                  </div>
                ) : null}
                {trx.qrisReviewNote ? (
                  <p className="text-xs text-muted-foreground italic">
                    Catatan rekonsiliasi: “{trx.qrisReviewNote}”
                    {trx.qrisReviewerName ? ` · ${trx.qrisReviewerName}` : ""}
                  </p>
                ) : null}
                {trx.qrisReopenCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#8a6107]">
                    <ReversalBadge
                      kind={
                        trx.qrisStatus === "PENDING"
                          ? "awaiting-review"
                          : "reopened"
                      }
                      count={trx.qrisReopenCount}
                      className="px-1.5 py-0.5 text-xs"
                    />
                    {trx.qrisReopenReason ? (
                      <span>{trx.qrisReopenReason}</span>
                    ) : null}
                  </div>
                ) : null}
                {canManageApprovals &&
                trx.qrisStatus === "PENDING" &&
                trx.status !== "VOID" ? (
                  <div className="no-print flex items-center justify-between border-t border-dashed border-line pt-2.5">
                    <span className="text-xs text-muted-foreground">
                      Cocokkan mutasi:
                    </span>
                    <QrisReviewActions
                      transactionId={trx.id}
                      invoiceNumber={trx.invoiceNumber}
                      total={nonCashAmount}
                      initialReference={trx.qrisReference}
                      qrisPhotoKey={trx.qrisPhotoKey}
                    />
                  </div>
                ) : canManageReversal && trx.status !== "VOID" ? (
                  <div className="no-print flex items-center justify-between border-t border-dashed border-line pt-2.5">
                    <span className="text-xs text-muted-foreground">
                      Koreksi rekonsiliasi:
                    </span>
                    {trx.shiftSettlementStatus === "VERIFIED" ? (
                      <Link
                        href="/admin/persetujuan/setoran?status=terverifikasi"
                        className="text-xs font-semibold text-muted-foreground underline hover:text-ink"
                        title="Buka kembali setoran terlebih dahulu"
                      >
                        Setoran terverifikasi
                      </Link>
                    ) : (
                      <ReopenQrisReviewActions
                        transactionId={trx.id}
                        invoiceNumber={trx.invoiceNumber}
                        total={nonCashAmount}
                      />
                    )}
                  </div>
                ) : null}
              </div>
            )}
          </div>

          {trx.originalPaymentMethod && trx.paymentMethodChangedAt ? (
            <div className="border-t border-line/80 bg-[#fffaf3] px-4 py-3 text-xs sm:px-5">
              <p className="font-bold text-[#8a6107]">Diubah staff</p>
              <p className="mt-0.5 text-muted-foreground">
                {lastPaymentMethodChangeDirection({
                  original: trx.originalPaymentMethod,
                  current: kind,
                  changedFrom: trx.paymentMethodChangedFrom,
                  changeCount: trx.paymentMethodChangeCount,
                })}{" "}
                · {formatDateTime(trx.paymentMethodChangedAt)}
                {trx.paymentMethodChangedByName
                  ? ` · ${trx.paymentMethodChangedByName}`
                  : ""}
              </p>
              {trx.paymentMethodChangeReason ? (
                <p className="mt-0.5 text-muted-foreground">
                  Alasan: “{trx.paymentMethodChangeReason}”
                </p>
              ) : null}
              {trx.paymentMethodChangeCount > 1 ? (
                <p className="mt-0.5 text-muted-foreground">
                  Total {trx.paymentMethodChangeCount}× perubahan metode.
                </p>
              ) : null}
            </div>
          ) : null}

          {trx.note ? (
            <div className="flex items-start gap-2 border-t border-line/80 px-4 py-3 text-sm text-ink sm:px-5">
              <StickyNote className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
              <p className="break-words">{trx.note}</p>
            </div>
          ) : null}

          {trx.status === "VOID" ? (
            <div className="flex items-start gap-2 border-t border-line/80 bg-berry-soft px-4 py-3 text-xs leading-relaxed text-berry sm:px-5">
              <Ban className="mt-0.5 size-3.5 shrink-0" />
              <p>
                Transaksi dibatalkan
                {trx.voidedAt ? ` ${formatDateTime(trx.voidedAt)}` : ""}.
                {trx.voidReason ? ` Alasan: ${trx.voidReason}` : ""}
              </p>
            </div>
          ) : null}
        </section>

        <section className="card p-4 sm:p-5">
          <h2 className="font-display text-base font-bold text-ink">
            Dicatat oleh
          </h2>
          <div className="mt-3 flex items-center gap-2.5">
            <Avatar name={trx.staffName} size="sm" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-ink">
                {trx.staffName}
              </p>
              <p className="text-xs text-muted-foreground">
                @{trx.staffUsername}
              </p>
            </div>
          </div>
          <p className="mt-3 flex items-center gap-1.5 text-sm text-ink">
            <Store className="size-3.5 text-muted-foreground" />
            {trx.branchName}
          </p>

          <div className="mt-4 rounded-xl border border-line/80 bg-[#fffaf3] p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                <CalendarClock className="size-3.5 text-muted-foreground" />
                Shift
              </p>
              <Badge
                tone={trx.shiftStatus === "OPEN" ? "warning" : "success"}
                className="px-1.5 py-0.5 text-xs"
              >
                {trx.shiftStatus === "OPEN" ? "Aktif" : "Selesai"}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {formatDateTime(trx.shiftOpenedAt)}
              {trx.shiftClosedAt
                ? ` – ${formatTime(trx.shiftClosedAt)}`
                : " · berjalan"}
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Transaksi ke-{trx.shiftPosition.index} dari{" "}
              {trx.shiftPosition.count} di shift ini
            </p>
            <Link
              href={`/shifts/${trx.shiftId}`}
              className={buttonClass({
                variant: "secondary",
                size: "sm",
                className: "no-print mt-3 w-full justify-center",
              })}
            >
              Buka detail shift
              <ArrowUpRight className="size-3.5" />
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
