"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import {
  cn,
  dayOffsetLabel,
  formatDate,
  formatRupiah,
  jakartaDateKey,
} from "@/lib/format";

/**
 * Tombol & modal verifikasi setoran kas aktual oleh admin (L13, AUDIT F04).
 * Nonaktif bila shift masih punya pengeluaran atau transaksi QRIS pending.
 */
export function SettlementReviewActions({
  shiftId,
  staffName,
  branchName,
  openedAt,
  closingCash,
  finalObligation,
  pendingExpenses,
  pendingQrisSales,
  stockSummary,
}: {
  shiftId: string;
  staffName: string;
  branchName: string;
  openedAt?: string;
  closingCash: number;
  finalObligation: number;
  pendingExpenses: number;
  pendingQrisSales: number;
  stockSummary?: {
    restockedQty: number;
    physicalStockQty: number;
    wasteQty: number;
    expectedRemainingQty: number;
    stockDifferenceQty: number;
    uncountedStockItems: number;
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actualSettlement, setActualSettlement] = useState<number | null>(
    null,
  );
  const [receivedDate, setReceivedDate] = useState(jakartaDateKey());
  const [note, setNote] = useState("");
  const [returnToKitchen, setReturnToKitchen] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const blocked = pendingExpenses > 0 || pendingQrisSales > 0;
  /** `null` = belum diketik; sengaja tidak diisi otomatis dari angka staff. */
  const difference =
    actualSettlement === null ? null : actualSettlement - finalObligation;
  const returnableQty = stockSummary?.physicalStockQty ?? 0;

  function openModal() {
    setActualSettlement(null);
    setReceivedDate(jakartaDateKey());
    setNote("");
    setReturnToKitchen(true);
    setError(null);
    setOpen(true);
  }

  async function submit() {
    if (saving) return;
    if (actualSettlement === null) {
      setError(
        "Hitung lalu ketik uang yang diterima. Ketik 0 bila tidak ada uang.",
      );
      return;
    }
    if (difference !== 0 && !note.trim()) {
      setError("Tulis catatan untuk menjelaskan selisih setoran.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(`/api/admin/shifts/${shiftId}/settlement`, {
      method: "PATCH",
      json: {
        actualSettlement,
        receivedDate: receivedDate || undefined,
        note: note.trim() || undefined,
        returnToKitchen,
      },
    });
    setSaving(false);
    if (!result.ok) {
      if (result.status === 409) {
        toast.error(result.error);
        setOpen(false);
        router.refresh();
        return;
      }
      setError(result.fields?.note ?? result.error);
      return;
    }
    toast.success("Setoran shift berhasil diverifikasi.");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button
        size="sm"
        className="min-h-11 text-sm sm:min-h-9"
        onClick={openModal}
        disabled={blocked}
        title={
          blocked
            ? "Proses pengeluaran dan rekonsiliasi QRIS yang masih menunggu terlebih dahulu."
            : undefined
        }
        aria-label={`Verifikasi setoran ${staffName}`}
      >
        <Check className="size-3.5" />
        Terima setoran
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Verifikasi setoran shift"
        description={`${staffName} · ${branchName}. Masukkan nominal uang fisik yang benar-benar diterima dari staff.`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button className="flex-1" onClick={submit} loading={saving}>
              Simpan verifikasi
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="space-y-1 rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Kewajiban setor final</span>
              <span className="font-bold text-ink">{formatRupiah(finalObligation)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Kas dihitung staff</span>
              <span className="font-semibold text-ink">{formatRupiah(closingCash)}</span>
            </div>
          </div>

          {finalObligation < 0 ? (
            <p className="rounded-xl bg-berry-soft px-3.5 py-2.5 text-xs leading-relaxed font-semibold text-berry">
              Pengeluaran shift ini lebih besar dari uang tunainya. Periksa dulu
              nominal pengeluarannya sebelum menerima setoran.
            </p>
          ) : null}

          {stockSummary ? (
            <div className="space-y-1 rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm">
              <p className="font-semibold text-ink">Serah-terima stok</p>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Restock diterima</span>
                <span className="font-semibold text-ink">
                  +{stockSummary.restockedQty} pcs
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Retur layak jual</span>
                <span className="font-semibold text-ink">
                  {stockSummary.physicalStockQty} pcs
                </span>
              </div>
              <div className="flex justify-between text-xs">
                <span className="text-muted-foreground">Waste / rusak</span>
                <span className="font-semibold text-ink">
                  {stockSummary.wasteQty} pcs
                </span>
              </div>
              <div className="flex justify-between border-t border-dashed border-line pt-1 text-xs">
                <span className="text-muted-foreground">
                  {stockSummary.uncountedStockItems > 0
                    ? `${stockSummary.uncountedStockItems} produk belum dihitung`
                    : "Selisih stok akhir"}
                </span>
                <span
                  className={cn(
                    "font-bold",
                    stockSummary.stockDifferenceQty === 0
                      ? "text-leaf"
                      : "text-berry",
                  )}
                >
                  {stockSummary.stockDifferenceQty === 0
                    ? "Sesuai"
                    : `${stockSummary.stockDifferenceQty > 0 ? "+" : ""}${stockSummary.stockDifferenceQty} pcs`}
                </span>
              </div>
            </div>
          ) : null}

          {stockSummary && stockSummary.stockDifferenceQty > 0 ? (
            <p className="rounded-xl bg-sun-soft px-3.5 py-2.5 text-xs leading-relaxed text-[#8a6107]">
              Barang lebih {stockSummary.stockDifferenceQty} pcs dari catatan.
              Hitung ulang barangnya sebelum dikembalikan ke stok.
            </p>
          ) : null}

          {returnableQty > 0 ? (
            <label
              htmlFor={`settlement-return-${shiftId}`}
              className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3"
            >
              <input
                id={`settlement-return-${shiftId}`}
                type="checkbox"
                checked={returnToKitchen}
                onChange={(event) => setReturnToKitchen(event.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-[#c05621]"
              />
              <span className="min-w-0">
                <span className="block text-sm font-semibold text-ink">
                  Kembalikan sisa layak jual ({returnableQty} pcs) ke stok dapur
                  (FIFO)
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  Dibuat sebagai batch retur ber-HPP moving average dan
                  dikeluarkan lebih dulu saat distribusi berikutnya. Lewati bila
                  sisa stok tidak benar-benar diterima dapur.
                </span>
              </span>
            </label>
          ) : null}

          <Field
            label="Tanggal uang diterima"
            htmlFor={`settlement-received-${shiftId}`}
            hint="Default hari ini (WIB). Ubah ke tanggal sebenarnya bila uang disetor H+1/H+2."
          >
            <Input
              id={`settlement-received-${shiftId}`}
              type="date"
              value={receivedDate}
              onChange={(event) => setReceivedDate(event.target.value)}
            />
            {openedAt ? (
              <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>Tanggal shift {formatDate(openedAt)}</span>
                <span aria-hidden>·</span>
                <span className="font-semibold text-ink">
                  {receivedDate
                    ? dayOffsetLabel(
                        openedAt,
                        `${receivedDate}T12:00:00+07:00`,
                      )
                    : "Pilih tanggal"}
                </span>
              </p>
            ) : null}
          </Field>

          <Field
            label="Uang setoran diterima"
            htmlFor={`settlement-${shiftId}`}
            required
          >
            <MoneyInput
              id={`settlement-${shiftId}`}
              value={actualSettlement ?? 0}
              placeholder={
                actualSettlement === null ? "Ketik uang yang diterima" : "0"
              }
              onValueChange={(value) => {
                setActualSettlement(value);
                setError(null);
              }}
              autoFocus
            />
          </Field>

          <div
            className={cn(
              "flex items-center justify-between rounded-xl px-3 py-2 text-sm",
              difference === null
                ? "bg-[#fff8ef] text-muted-foreground"
                : difference === 0
                  ? "bg-leaf-soft text-leaf"
                  : difference > 0
                    ? "bg-sun-soft text-[#81631b]"
                    : "bg-berry-soft text-berry",
            )}
          >
            <span className="font-semibold">
              {difference === null
                ? "Selisih tampil setelah uang diketik"
                : difference === 0
                  ? "Setoran pas sesuai kewajiban"
                  : difference > 0
                    ? "Setoran lebih"
                    : "Setoran kurang"}
            </span>
            {difference !== null ? (
              <span className="font-display font-extrabold">
                {difference > 0 ? "+" : ""}
                {formatRupiah(difference)}
              </span>
            ) : null}
          </div>

          <Field
            label="Catatan serah-terima"
            htmlFor={`settlement-note-${shiftId}`}
            required={Boolean(difference)}
            optional={!difference}
          >
            <Textarea
              id={`settlement-note-${shiftId}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder={
                difference
                  ? "mis. Kekurangan Rp 5.000 dipotong dari komisi"
                  : "mis. Uang dan sisa stok sudah diterima lengkap"
              }
              className="min-h-[68px]"
            />
          </Field>
        </div>

        {error ? (
          <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-berry">
            <CircleAlert className="size-3.5" />
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
