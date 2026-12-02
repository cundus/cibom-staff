"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";

/**
 * Buka kembali shift tutup agar staff bisa memperbaiki uang/stok/transaksi
 * (R03). Hanya tampil untuk admin dan shift yang setorannya belum diverifikasi.
 */
export function ReopenShiftActions({
  shiftId,
  staffName,
  closingCash,
}: {
  shiftId: string;
  staffName: string;
  closingCash: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (saving) return;
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setError("Tulis alasan minimal 10 karakter.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(`/api/admin/shifts/${shiftId}/reopen`, {
      method: "PATCH",
      json: { reason: trimmed },
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.fields?.reason ?? result.error);
      return;
    }
    setOpen(false);
    setReason("");
    toast.success("Shift dibuka kembali. Minta staff menghitung ulang kas & stok.");
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => {
          setReason("");
          setError(null);
          setOpen(true);
        }}
      >
        <RotateCcw className="size-3.5" />
        Buka kembali shift
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Buka kembali shift"
        description={`Shift ${staffName} akan aktif lagi agar kas, stok, atau transaksi bisa dikoreksi.`}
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
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={saving}
            >
              Buka kembali
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-xl bg-sun-soft px-3 py-2.5 text-[11px] leading-relaxed text-[#8a6107]">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Kas tercatat {formatRupiah(closingCash)} dan hitung stok fisik akan
              dikosongkan. Staff wajib menutup shift lagi setelah koreksi selesai.
            </span>
          </div>
          <Field label="Alasan membuka kembali" htmlFor="reopen-reason" required>
            <Textarea
              id="reopen-reason"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              maxLength={300}
              placeholder="mis. Uang fisik salah hitung Rp 100.000"
              className="min-h-[72px]"
              autoFocus
            />
          </Field>
          {error ? (
            <p role="alert" className="text-[11px] font-semibold text-berry">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
