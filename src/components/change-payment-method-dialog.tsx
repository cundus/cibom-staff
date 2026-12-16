"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRightLeft, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { ProofUploadInput } from "@/components/proof-upload-input";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { PaymentKindIcon } from "@/components/payment-kind-badge";
import { cn, formatRupiah } from "@/lib/format";
import {
  PAYMENT_CORRECTION_WINDOW_MINUTES,
  PAYMENT_KIND_LABELS,
  isPaymentCorrectionWindowOpen,
  nonCashPartOf,
  paymentKind,
  paymentMethodDirection,
  type PaymentKind,
} from "@/lib/payment-method";

export type CorrectablePaymentMethod = "CASH" | "QRIS";

/** Pilihan tujuan koreksi; campur bisa dipilih lagi untuk membetulkan nominal. */
const TARGETS: Record<PaymentKind, PaymentKind[]> = {
  CASH: ["QRIS", "SPLIT"],
  QRIS: ["CASH", "SPLIT"],
  SPLIT: ["SPLIT", "CASH", "QRIS"],
};

export type PaymentMethodCorrectionTransaction = {
  id: string;
  invoiceNumber: string;
  paymentMethod: CorrectablePaymentMethod;
  paymentMethodName?: string | null;
  total: number;
  splitCashAmount: number;
  qrisReference: string | null;
  qrisPhotoKey: string | null;
  createdAt: string;
  qrisStatus: "PENDING" | "VERIFIED" | "DISPUTED" | null;
  originalPaymentMethod?: CorrectablePaymentMethod | null;
  paymentMethodChangedAt?: string | null;
  paymentMethodChangeReason?: string | null;
  paymentMethodChangeCount?: number;
  paymentMethodChangedFrom?: PaymentKind | null;
};

export type PaymentMethodCorrectionResult = {
  transaction: PaymentMethodCorrectionTransaction & {
    cashReceived: number;
    changeAmount: number;
    paymentMethodName: string | null;
    paymentMethodChangedFrom: PaymentKind | null;
    paymentMethodChangedAt: string;
    paymentMethodChangeReason: string | null;
    paymentMethodChangeCount: number;
  };
  totals: {
    totalSales: number;
    totalCashSales: number;
    totalQrisSales: number;
    totalTransactions: number;
    totalItemsSold: number;
  };
};

/**
 * Dialog koreksi metode bayar mandiri (H06). Tombol hanya tampil selama
 * transaksi masih dalam jendela 15 menit; server tetap menjadi penentu akhir.
 */
export function ChangePaymentMethodDialog({
  shiftId,
  transaction,
  nonCashMethods = [],
  onChanged,
  className,
}: {
  shiftId: string;
  transaction: PaymentMethodCorrectionTransaction;
  /** Metode non-tunai aktif; pilihan hanya tampil bila lebih dari satu. */
  nonCashMethods?: { id: string; name: string }[];
  onChanged?: (result: PaymentMethodCorrectionResult) => void;
  className?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [qrisReference, setQrisReference] = useState("");
  const [qrisPhotoKey, setQrisPhotoKey] = useState<string | null>(null);
  const [cashReceived, setCashReceived] = useState(transaction.total);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});

  const currentKind = paymentKind(transaction);
  const targets = TARGETS[currentKind];
  const [chosenTarget, setTargetMethod] = useState<PaymentKind>(targets[0]);
  const targetMethod = targets.includes(chosenTarget)
    ? chosenTarget
    : targets[0];
  const [splitCash, setSplitCash] = useState(transaction.splitCashAmount);
  const [nonCashMethodId, setNonCashMethodId] = useState<string | null>(null);
  const direction = paymentMethodDirection(currentKind, targetMethod);
  const total = transaction.total;
  const splitValid = splitCash > 0 && splitCash < total;
  /** Dari tunai belum ada bukti apa pun, jadi referensi dan foto wajib. */
  const needsProof = currentKind === "CASH";
  const currentNonCashName =
    nonCashMethods.find((method) => method.id === nonCashMethodId)?.name ??
    (currentKind === "CASH" ? "QRIS" : (transaction.paymentMethodName ?? "QRIS"));

  function clearErrors() {
    setError(null);
    setFields({});
  }
  const isVerifiedQris =
    transaction.paymentMethod === "QRIS" &&
    transaction.qrisStatus === "VERIFIED";
  const withinWindow = isPaymentCorrectionWindowOpen(transaction.createdAt);

  function openDialog() {
    setReason("");
    setQrisReference(transaction.qrisReference ?? "");
    setQrisPhotoKey(transaction.qrisPhotoKey);
    setCashReceived(transaction.total);
    setTargetMethod(targets[0]);
    setSplitCash(transaction.splitCashAmount);
    setNonCashMethodId(null);
    setError(null);
    setFields({});
    setOpen(true);
  }

  if (!withinWindow) return null;

  function handleClose() {
    if (!saving) setOpen(false);
  }

  async function submit() {
    if (saving) return;

    const trimmedReason = reason.trim();
    if (trimmedReason.length < 5) {
      setFields({ reason: "Tulis alasan minimal 5 karakter." });
      setError("Alasan koreksi minimal 5 karakter.");
      return;
    }
    if (targetMethod === "SPLIT" && !splitValid) {
      const message =
        splitCash >= total
          ? "Bagian tunai harus kurang dari total."
          : "Isi bagian yang dibayar tunai.";
      setFields({ splitCashAmount: message });
      setError(message);
      return;
    }
    if (
      targetMethod === "SPLIT" &&
      currentKind === "SPLIT" &&
      splitCash === transaction.splitCashAmount &&
      !nonCashMethodId
    ) {
      setError("Pembagiannya masih sama. Ubah nominal tunainya dulu.");
      return;
    }
    if (targetMethod !== "CASH") {
      if (needsProof && !qrisReference.trim()) {
        setFields({ qrisReference: "Isi nomor referensi / RRN QRIS." });
        setError("Nomor referensi QRIS wajib diisi.");
        return;
      }
      if (needsProof && !qrisPhotoKey) {
        setFields({ qrisPhotoKey: "Foto bukti QRIS wajib diunggah." });
        setError("Foto bukti QRIS wajib diunggah.");
        return;
      }
    } else if (cashReceived < transaction.total) {
      setFields({ cashReceived: "Nominal tunai minimal sama dengan total." });
      setError("Uang tunai yang diterima belum cukup.");
      return;
    }

    setSaving(true);
    setError(null);
    setFields({});

    const result = await apiRequest<PaymentMethodCorrectionResult>(
      `/api/shifts/${shiftId}/transactions/${transaction.id}/payment-method`,
      {
        method: "PATCH",
        json: {
          targetMethod,
          reason: trimmedReason,
          splitCashAmount: targetMethod === "SPLIT" ? splitCash : undefined,
          paymentMethodId:
            targetMethod === "CASH" ? undefined : (nonCashMethodId ?? undefined),
          qrisReference:
            targetMethod === "CASH"
              ? undefined
              : qrisReference.trim() || undefined,
          qrisPhotoKey:
            targetMethod === "CASH" ? undefined : (qrisPhotoKey ?? undefined),
          cashReceived:
            targetMethod === "CASH" ? cashReceived : undefined,
        },
      },
    );

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success(`Metode bayar diubah: ${direction}.`);
    setOpen(false);
    if (onChanged) onChanged(result.data);
    else router.refresh();
  }

  return (
    <span className={className}>
      <Button
        type="button"
        size="xs"
        variant="secondary"
        className="gap-1"
        onClick={openDialog}
        title={isVerifiedQris ? "QRIS sudah diverifikasi admin" : undefined}
      >
        <ArrowRightLeft className="size-3" />
        Ubah metode
      </Button>

      <Modal
        open={open}
        onClose={handleClose}
        title="Ubah metode bayar"
        description={`${transaction.invoiceNumber} · ${direction}`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={handleClose}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={isVerifiedQris || saving}
            >
              Simpan perubahan
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-[#f8f1e8] px-3.5 py-3">
            <div>
              <p className="text-xs font-semibold text-muted-foreground">
                Metode saat ini
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {PAYMENT_KIND_LABELS[currentKind]}
              </p>
              {currentKind === "SPLIT" ? (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Tunai {formatRupiah(transaction.splitCashAmount)}
                  <br />
                  {transaction.paymentMethodName ?? "QRIS"}{" "}
                  {formatRupiah(nonCashPartOf(transaction))}
                </p>
              ) : null}
            </div>
            <div className="text-right">
              <p className="text-xs font-semibold text-muted-foreground">
                Total
              </p>
              <p className="mt-0.5 text-sm font-bold text-ink">
                {formatRupiah(transaction.total)}
              </p>
            </div>
          </div>

          {isVerifiedQris ? (
            <div className="flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Transaksi QRIS ini sudah diverifikasi admin. Minta admin membuka
                kembali rekonsiliasi QRIS sebelum mengubahnya.
              </span>
            </div>
          ) : null}

          <div>
            <p className="mb-2 text-sm font-semibold text-muted-foreground">
              Seharusnya dibayar
            </p>
            <div
              className={cn(
                "grid gap-2 rounded-xl bg-[#f6eee5] p-1",
                targets.length === 3 ? "grid-cols-3" : "grid-cols-2",
              )}
            >
              {targets.map((target) => (
                <button
                  key={target}
                  type="button"
                  aria-pressed={targetMethod === target}
                  onClick={() => {
                    setTargetMethod(target);
                    clearErrors();
                  }}
                  className={cn(
                    "flex min-h-11 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-semibold transition",
                    targetMethod === target
                      ? "bg-white text-ink shadow-sm"
                      : "text-muted-foreground hover:text-ink",
                  )}
                >
                  <PaymentKindIcon kind={target} className="size-4 shrink-0" />
                  {PAYMENT_KIND_LABELS[target]}
                </button>
              ))}
            </div>
          </div>

          {targetMethod === "SPLIT" ? (
            <div className="space-y-2">
              <label
                htmlFor="payment-correction-split-cash"
                className="block text-sm font-semibold text-muted-foreground"
              >
                Bagian yang dibayar tunai
              </label>
              <MoneyInput
                id="payment-correction-split-cash"
                value={splitCash}
                onValueChange={(value) => {
                  setSplitCash(value);
                  clearErrors();
                }}
                size="lg"
              />
              <p
                className={cn(
                  "text-sm font-semibold",
                  splitCash < total ? "text-leaf" : "text-berry",
                )}
              >
                {splitCash < total
                  ? `Sisa lewat ${currentNonCashName}: ${formatRupiah(total - splitCash)}`
                  : "Bagian tunai harus kurang dari total."}
              </p>
            </div>
          ) : null}

          {targetMethod !== "CASH" && nonCashMethods.length > 1 ? (
            <Field
              label="Metode non-tunai"
              htmlFor="payment-correction-method"
              error={fields.paymentMethodId}
            >
              <Select
                id="payment-correction-method"
                value={nonCashMethodId ?? ""}
                onChange={(event) => {
                  setNonCashMethodId(event.target.value || null);
                  clearErrors();
                }}
              >
                <option value="">
                  {currentKind === "CASH"
                    ? "QRIS"
                    : `Tetap ${transaction.paymentMethodName ?? "QRIS"}`}
                </option>
                {nonCashMethods.map((method) => (
                  <option key={method.id} value={method.id}>
                    {method.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <Field
            label="Alasan koreksi"
            htmlFor="payment-correction-reason"
            required
            error={fields.reason}
            hint="Minimal 5 karakter. Alasan tersimpan di audit log."
          >
            <Textarea
              id="payment-correction-reason"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
                setFields({});
              }}
              placeholder={
                targetMethod === "SPLIT"
                  ? "mis. Sebagian dibayar tunai, sisanya QRIS"
                  : targetMethod === "QRIS"
                    ? "mis. Pelanggan ternyata bayar QRIS, tunai dibatalkan"
                    : "mis. Pelanggan bayar tunai, QRIS gagal diproses"
              }
              maxLength={300}
            />
          </Field>

          {targetMethod !== "CASH" ? (
            <>
              <Field
                label="Nomor referensi / RRN QRIS"
                htmlFor="payment-correction-qris-reference"
                required={needsProof}
                error={fields.qrisReference}
              >
                <Input
                  id="payment-correction-qris-reference"
                  value={qrisReference}
                  onChange={(event) => {
                    setQrisReference(event.target.value);
                    setError(null);
                    setFields({});
                  }}
                  maxLength={64}
                  placeholder="mis. 412398001234"
                />
              </Field>
              <ProofUploadInput
                value={qrisPhotoKey}
                onChange={(key) => {
                  setQrisPhotoKey(key);
                  setError(null);
                  setFields({});
                }}
                folder="qris"
                label={`Foto bukti QRIS (${needsProof ? "Wajib" : "Opsional"})`}
                hint="Ambil screenshot notifikasi dana masuk atau foto bukti pembayaran pelanggan."
                required={needsProof}
                disabled={saving}
                error={fields.qrisPhotoKey}
              />
            </>
          ) : (
            <>
              <div>
                <label
                  htmlFor="payment-correction-cash"
                  className="mb-1.5 block text-sm font-semibold text-muted-foreground"
                >
                  Uang tunai diterima
                </label>
                <MoneyInput
                  id="payment-correction-cash"
                  value={cashReceived}
                  onValueChange={(value) => {
                    setCashReceived(value);
                    setError(null);
                    setFields({});
                  }}
                  size="lg"
                />
              </div>
              <div
                className={`flex items-center justify-between rounded-xl px-3.5 py-3 ${
                  cashReceived >= transaction.total
                    ? "bg-leaf-soft"
                    : "bg-berry-soft"
                }`}
              >
                <span
                  className={`text-sm font-semibold ${
                    cashReceived >= transaction.total
                      ? "text-leaf"
                      : "text-berry"
                  }`}
                >
                  {cashReceived >= transaction.total
                    ? "Kembalian"
                    : "Uang masih kurang"}
                </span>
                <span
                  className={`font-display text-lg font-extrabold ${
                    cashReceived >= transaction.total
                      ? "text-leaf"
                      : "text-berry"
                  }`}
                >
                  {formatRupiah(
                    Math.abs(cashReceived - transaction.total),
                  )}
                </span>
              </div>
            </>
          )}

          {error ? (
            <div className="flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
            <PaymentKindIcon
              kind={targetMethod}
              className="mt-0.5 size-3.5 shrink-0"
            />
            Perubahan hanya bisa sampai {PAYMENT_CORRECTION_WINDOW_MINUTES}{" "}
            menit sejak transaksi dibuat dan tercatat di audit log. Setelah itu
            hubungi Admin.
          </p>
        </div>
      </Modal>
    </span>
  );
}
