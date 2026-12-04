"use client";

import { useRef, useState, type ChangeEvent, type RefObject } from "react";
import {
  AlertCircle,
  Camera,
  Eye,
  ImagePlus,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { compressImage } from "@/lib/image-compress";
import {
  MAX_PROOF_IMAGE_BYTES,
  PROOF_MIME_TYPES,
  isProofMimeType,
  proofFileUrl,
  type ProofFolder,
} from "@/lib/proof-image";
import { cn } from "@/lib/format";

export type ProofUploadInputProps = {
  value: string | null;
  onChange: (key: string | null) => void;
  folder?: ProofFolder;
  label?: string;
  hint?: string;
  required?: boolean;
  disabled?: boolean;
  error?: string;
  className?: string;
  /** Ubah cara membentuk URL pratinjau; default `/api/files/<key>`. */
  buildFileUrl?: (key: string) => string;
};

function defaultFileUrl(key: string) {
  return proofFileUrl(key);
}

/**
 * Input foto bukti mobile-first: ambil dari kamera (`capture="environment"`)
 * atau galeri, kompres otomatis, unggah ke `/api/uploads/proof`, lalu simpan
 * key-nya lewat `onChange`.
 */
export function ProofUploadInput({
  value,
  onChange,
  folder = "misc",
  label = "Foto bukti",
  hint,
  required = false,
  disabled = false,
  error,
  className,
  buildFileUrl = defaultFileUrl,
}: ProofUploadInputProps) {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);

  const busy = disabled || uploading;
  const displayError = error ?? localError;
  const previewSrc = value ? buildFileUrl(value) : null;

  async function handleFile(file: File | undefined) {
    if (!file || disabled) return;

    setLocalError(null);
    if (!file.type.startsWith("image/")) {
      setLocalError("Berkas yang dipilih bukan gambar.");
      return;
    }

    setUploading(true);
    try {
      const prepared = await compressImage(file);
      if (!isProofMimeType(prepared.type)) {
        throw new Error(
          "Format foto tidak didukung browser ini. Gunakan JPG, PNG, atau WebP.",
        );
      }
      if (prepared.size > MAX_PROOF_IMAGE_BYTES) {
        throw new Error("Ukuran foto masih di atas 2 MB setelah dikompres.");
      }

      const body = new FormData();
      body.append("file", prepared, prepared.name);
      body.append("folder", folder);

      const response = await fetch("/api/uploads/proof", {
        method: "POST",
        body,
      });
      const payload = (await response.json().catch(() => ({}))) as {
        key?: unknown;
        error?: unknown;
      };

      if (!response.ok) {
        throw new Error(
          typeof payload.error === "string"
            ? payload.error
            : "Gagal mengunggah foto bukti.",
        );
      }
      if (typeof payload.key !== "string" || payload.key.length === 0) {
        throw new Error("Server tidak mengembalikan kunci foto.");
      }

      onChange(payload.key);
    } catch (uploadError) {
      setLocalError(
        uploadError instanceof Error
          ? uploadError.message
          : "Gagal mengunggah foto bukti.",
      );
    } finally {
      setUploading(false);
    }
  }

  function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset agar memilih berkas yang sama lagi tetap memicu onChange.
    event.target.value = "";
    void handleFile(file);
  }

  function openPicker(ref: RefObject<HTMLInputElement | null>) {
    if (busy) return;
    ref.current?.click();
  }

  function removePhoto() {
    setLocalError(null);
    onChange(null);
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="field-label mb-0" aria-required={required}>
          {label}
          {required ? <span className="ml-0.5 text-brand">*</span> : null}
        </span>
        <span className="text-xs text-muted-foreground">
          JPG/PNG/WebP · otomatis dikompres, maks 2 MB
        </span>
      </div>

      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        disabled={busy}
        onChange={handleInputChange}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept={PROOF_MIME_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        disabled={busy}
        onChange={handleInputChange}
      />

      {uploading ? (
        <div
          className="flex min-h-24 items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-[#fffaf3] px-4 py-5 text-sm font-medium text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          <LoaderCircle className="size-5 animate-spin text-brand" />
          Mengompres & mengunggah foto…
        </div>
      ) : value && previewSrc ? (
        <div className="flex items-start gap-3 rounded-2xl border border-line bg-[#fffaf3] p-2.5">
          <button
            type="button"
            onClick={() => setZoomOpen(true)}
            disabled={disabled}
            aria-label="Lihat foto bukti ukuran penuh"
            className="group relative size-20 shrink-0 overflow-hidden rounded-xl border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewSrc}
              alt="Pratinjau foto bukti"
              className="size-full object-cover"
            />
            <span className="absolute inset-0 grid place-items-center bg-espresso/0 text-white opacity-0 transition group-hover:bg-espresso/35 group-hover:opacity-100">
              <Eye className="size-5" />
            </span>
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-ink">
              Foto bukti terunggah
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ketuk foto untuk melihat ukuran penuh.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => openPicker(galleryInputRef)}
              >
                <RefreshCw className="size-4" />
                Ganti
              </Button>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => openPicker(cameraInputRef)}
              >
                <Camera className="size-4" />
                Ambil ulang
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={busy}
                onClick={removePhoto}
              >
                <Trash2 className="size-4" />
                Hapus
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-line bg-[#fffaf3] p-3">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="md"
              variant="primary"
              disabled={busy}
              onClick={() => openPicker(cameraInputRef)}
            >
              <Camera className="size-4" />
              Ambil foto
            </Button>
            <Button
              type="button"
              size="md"
              variant="secondary"
              disabled={busy}
              onClick={() => openPicker(galleryInputRef)}
            >
              <ImagePlus className="size-4" />
              Pilih galeri
            </Button>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {hint ??
              "Gunakan kamera untuk bukti langsung, atau pilih gambar yang sudah ada di galeri."}
          </p>
        </div>
      )}

      {displayError ? (
        <p
          className="flex items-start gap-1.5 text-sm font-medium text-berry"
          role="alert"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {displayError}
        </p>
      ) : null}

      <Modal
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        title="Foto bukti"
        description="Pratinjau foto bukti yang akan disimpan."
        size="lg"
      >
        {previewSrc ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src={previewSrc}
            alt="Foto bukti ukuran penuh"
            className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-xl object-contain"
          />
        ) : null}
      </Modal>
    </div>
  );
}
