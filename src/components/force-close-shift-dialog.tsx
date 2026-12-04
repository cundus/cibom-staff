"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LockKeyhole, ShieldAlert, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { REVERSAL_REASON_MIN } from "@/components/reversal-dialog";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";

/**
 * Tutup paksa shift yang masih OPEN oleh admin (AUDIT F05), mis. staff
 * berhenti mendadak atau tidak bisa mengakses akunnya. Admin mengisi kas fisik
 * dan stok dihitung, lalu shift masuk antrian verifikasi setoran.
 *
 * Dipakai di detail shift dan kartu Live Shift Berjalan (H09).
 */
export function ForceCloseShiftDialog({
  shiftId,
  staffName,
  expectedCash,
  triggerLabel = "Tutup paksa shift",
  triggerClassName,
}: {
  shiftId: string;
  staffName: string;
  expectedCash: number;
  triggerLabel?: string;
  triggerClassName?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closingCash, setClosingCash] = useState(expectedCash);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const difference = closingCash - expectedCash;

  function openModal() {
    setClosingCash(expectedCash);
    setNotes("");
    setReason("");
    setError(null);
    setOpen(true);
  }

  async function submit() {
    if (saving) return;
    const trimmed = reason.trim();
    if (trimmed.length < REVERSAL_REASON_MIN) {
      setError(`Tulis alasan minimal ${REVERSAL_REASON_MIN} karakter.`);
      return;
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest(`/api/admin/shifts/${shiftId}/force-close`, {
      method: "POST",
      json: {
        closingCash,
        notes: notes.trim() || undefined,
        reason: trimmed,
      },
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.fields?.reason ?? result.error);
      return;
    }

    toast.success("Shift ditutup paksa dan menunggu verifikasi setoran.");
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button
        variant="danger"
        size="sm"
        className={cn("min-h-11 sm:min-h-9", triggerClassName)}
        onClick={openModal}
        aria-label={`Tutup paksa shift ${staffName}`}
      >
        <ShieldAlert className="size-3.5" />
        {triggerLabel}
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Tutup paksa shift"
        description={`Tutup shift ${staffName} meskipun staff tidak bisa menutupnya sendiri.`}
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
            <Button
              variant="danger"
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={saving}
            >
              Tutup paksa
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Shift langsung ditutup dan masuk antrian verifikasi setoran.
              Tindakan ini tercatat di audit log beserta alasannya.
            </span>
          </div>

          <div className="space-y-1 rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Kas seharusnya</span>
              <span className="font-bold text-ink">
                {formatRupiah(expectedCash)}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Kas fisik dihitung</span>
              <span className="font-semibold text-ink">
                {formatRupiah(closingCash)}
              </span>
            </div>
          </div>

          <Field
            label="Uang tunai fisik dihitung"
            htmlFor={`force-close-cash-${shiftId}`}
            required
          >
            <MoneyInput
              id={`force-close-cash-${shiftId}`}
              value={closingCash}
              onValueChange={(value) => {
                setClosingCash(value);
                setError(null);
              }}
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
                ? "Kas sesuai"
                : difference > 0
                  ? "Kas lebih"
                  : "Kas kurang"}
            </span>
            <span className="font-display font-extrabold">
              {difference > 0 ? "+" : ""}
              {formatRupiah(difference)}
            </span>
          </div>

          <Field
            label="Catatan shift"
            htmlFor={`force-close-notes-${shiftId}`}
            optional
            hint="Boleh diisi kondisi kas, stok, atau kejadian saat penutupan."
          >
            <Textarea
              id={`force-close-notes-${shiftId}`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              placeholder="mis. Staff berhenti mendadak, kas dan stok dihitung admin"
              className="min-h-[68px]"
            />
          </Field>

          <Field
            label="Alasan tutup paksa"
            htmlFor={`force-close-reason-${shiftId}`}
            required
            hint={`Minimal ${REVERSAL_REASON_MIN} karakter.`}
          >
            <Textarea
              id={`force-close-reason-${shiftId}`}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              maxLength={300}
              placeholder="mis. Staff berhenti mendadak dan tidak bisa menutup shift"
              className="min-h-[72px]"
            />
          </Field>

          {error ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-sm font-semibold text-berry"
            >
              <LockKeyhole className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
