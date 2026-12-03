"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";

/**
 * Tombol & modal verifikasi setoran kas aktual oleh admin (L13, AUDIT F04).
 * Nonaktif bila shift masih punya pengeluaran atau transaksi QRIS pending.
 */
export function SettlementReviewActions({
  shiftId,
  staffName,
  branchName,
  closingCash,
  finalObligation,
  pendingExpenses,
  pendingQrisSales,
}: {
  shiftId: string;
  staffName: string;
  branchName: string;
  closingCash: number;
  finalObligation: number;
  pendingExpenses: number;
  pendingQrisSales: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actualSettlement, setActualSettlement] = useState(closingCash);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const blocked = pendingExpenses > 0 || pendingQrisSales > 0;
  const difference = actualSettlement - finalObligation;

  function openModal() {
    setActualSettlement(closingCash);
    setNote("");
    setError(null);
    setOpen(true);
  }

  async function submit() {
    if (saving) return;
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
        note: note.trim() || undefined,
      },
    });
    setSaving(false);
    if (!result.ok) {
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

          <Field
            label="Uang setoran diterima"
            htmlFor={`settlement-${shiftId}`}
            required
          >
            <MoneyInput
              id={`settlement-${shiftId}`}
              value={actualSettlement}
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
              difference === 0
                ? "bg-leaf-soft text-leaf"
                : difference > 0
                  ? "bg-sun-soft text-[#81631b]"
                  : "bg-berry-soft text-berry",
            )}
          >
            <span className="font-semibold">
              {difference === 0
                ? "Setoran pas sesuai kewajiban"
                : difference > 0
                  ? "Setoran lebih"
                  : "Setoran kurang"}
            </span>
            <span className="font-display font-extrabold">
              {difference > 0 ? "+" : ""}
              {formatRupiah(difference)}
            </span>
          </div>

          <Field
            label="Catatan serah-terima"
            htmlFor={`settlement-note-${shiftId}`}
            required={difference !== 0}
            optional={difference === 0}
          >
            <Textarea
              id={`settlement-note-${shiftId}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder={
                difference !== 0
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
