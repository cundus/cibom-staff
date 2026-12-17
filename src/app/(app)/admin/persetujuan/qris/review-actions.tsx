"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, ImageOff, RotateCw, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";
import { proofFileUrl } from "@/lib/proof-image";

/**
 * Tombol cocokkan / tandai bermasalah satu transaksi QRIS PENDING (L12, AUDIT
 * F03). Saat mencocokkan, admin boleh melengkapi nomor referensi dari mutasi
 * rekening. Saat menandai bermasalah, alasan wajib diisi.
 */
export function QrisReviewActions({
  transactionId,
  invoiceNumber,
  total,
  initialReference,
  qrisPhotoKey,
}: {
  transactionId: string;
  invoiceNumber: string;
  total: number;
  initialReference: string | null;
  qrisPhotoKey: string | null;
}) {
  const router = useRouter();
  const [modalMode, setModalMode] = useState<"VERIFIED" | "DISPUTED" | null>(null);
  const [saving, setSaving] = useState<"VERIFIED" | "DISPUTED" | null>(null);
  const [reference, setReference] = useState(initialReference ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [photoRetry, setPhotoRetry] = useState(0);

  async function submit(decision: "VERIFIED" | "DISPUTED", customRef?: string) {
    if (saving) return;
    setSaving(decision);
    setError(null);
    const trimmedRef = (customRef ?? reference).trim();
    const result = await apiRequest(`/api/admin/transactions/${transactionId}/qris`, {
      method: "PATCH",
      json: {
        decision,
        reference: trimmedRef || undefined,
        note: note.trim() || undefined,
      },
    });
    setSaving(null);
    if (!result.ok) {
      const msg = result.fields?.note ?? result.fields?.reference ?? result.error;
      if (result.status === 409) {
        toast.error(msg);
        setModalMode(null);
        router.refresh();
        return;
      }
      if (modalMode) setError(msg);
      else toast.error(msg);
      return;
    }
    toast.success(
      decision === "VERIFIED"
        ? "Pembayaran QRIS terverifikasi."
        : "Transaksi QRIS ditandai bermasalah.",
    );
    setModalMode(null);
    router.refresh();
  }

  function openModal(mode: "VERIFIED" | "DISPUTED") {
    setReference(initialReference ?? "");
    setNote("");
    setError(null);
    setPhotoFailed(false);
    setModalMode(mode);
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11 text-sm sm:min-h-9"
          onClick={() => openModal("DISPUTED")}
          disabled={saving !== null}
          aria-label={`Tandai QRIS ${invoiceNumber} bermasalah`}
        >
          <X className="size-3.5" />
          Bermasalah
        </Button>
        <Button
          size="sm"
          className="min-h-11 text-sm sm:min-h-9"
          onClick={() =>
            initialReference ? void submit("VERIFIED", initialReference) : openModal("VERIFIED")
          }
          loading={saving === "VERIFIED" && modalMode === null}
          disabled={saving !== null}
          aria-label={`Verifikasi QRIS ${invoiceNumber}`}
        >
          <Check className="size-3.5" />
          Cocok
        </Button>
      </div>

      <Modal
        open={modalMode !== null}
        onClose={() => {
          if (!saving) setModalMode(null);
        }}
        title={
          modalMode === "VERIFIED"
            ? "Cocokkan pembayaran QRIS"
            : "Tandai QRIS bermasalah"
        }
        description={
          modalMode === "VERIFIED"
            ? `${invoiceNumber} · ${formatRupiah(total)}. Transaksi ini belum memiliki nomor referensi dari kasir; kamu bisa mengisi RRN dari mutasi rekening sebelum menyetujui.`
            : `${invoiceNumber} · ${formatRupiah(total)}. Pembayaran yang tidak masuk ke mutasi rekening akan menambah kewajiban setor final staff.`
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setModalMode(null)}
              disabled={saving !== null}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={() => modalMode && void submit(modalMode)}
              loading={saving !== null}
            >
              {modalMode === "VERIFIED" ? "Verifikasi QRIS" : "Tandai bermasalah"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          {qrisPhotoKey ? (
            <div className="rounded-2xl border border-line bg-[#fffaf3] p-2.5">
              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                Foto bukti QRIS dari kasir
              </p>
              {photoFailed ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-white px-3 py-5 text-center">
                  <ImageOff className="size-4 text-berry" />
                  <p className="text-xs font-medium text-muted-foreground">
                    Foto bukti gagal dimuat.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setPhotoFailed(false);
                      setPhotoRetry((c) => c + 1);
                    }}
                  >
                    <RotateCw className="size-3.5" />
                    Coba lagi
                  </Button>
                </div>
              ) : (
                <a
                  href={proofFileUrl(qrisPhotoKey)}
                  target="_blank"
                  rel="noreferrer"
                  className="block overflow-hidden rounded-xl border border-line bg-white"
                  title="Buka foto ukuran penuh di tab baru"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={
                      photoRetry > 0
                        ? `${proofFileUrl(qrisPhotoKey)}?retry=${photoRetry}`
                        : proofFileUrl(qrisPhotoKey)
                    }
                    alt={`Foto bukti QRIS ${invoiceNumber}`}
                    onError={() => setPhotoFailed(true)}
                    className="mx-auto max-h-60 w-full object-contain"
                  />
                </a>
              )}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-line bg-[#fffaf3] px-3 py-2 text-xs text-muted-foreground">
              Transaksi ini tidak memiliki foto bukti (data lama sebelum wajib foto QRIS).
            </p>
          )}
          <Field
            label="No. referensi / RRN mutasi"
            htmlFor={`qris-ref-${transactionId}`}
            optional
          >
            <Input
              id={`qris-ref-${transactionId}`}
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              maxLength={64}
              placeholder="mis. 412398001234"
              autoFocus={modalMode === "VERIFIED"}
            />
          </Field>
          <Field
            label={modalMode === "DISPUTED" ? "Alasan bermasalah" : "Catatan"}
            htmlFor={`qris-note-${transactionId}`}
            required={modalMode === "DISPUTED"}
            optional={modalMode !== "DISPUTED"}
          >
            <Textarea
              id={`qris-note-${transactionId}`}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={200}
              placeholder={
                modalMode === "DISPUTED"
                  ? "mis. Tidak ditemukan di mutasi rekening merchant"
                  : "mis. Cocok dengan mutasi pukul 14:22"
              }
              className="min-h-[72px]"
              autoFocus={modalMode === "DISPUTED"}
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
