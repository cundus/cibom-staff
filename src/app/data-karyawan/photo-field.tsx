"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { Camera, ImagePlus, LoaderCircle, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { compressImage } from "@/lib/image-compress";
import { MAX_PROOF_IMAGE_BYTES, isProofMimeType } from "@/lib/proof-image";

/** Foto diri dari kamera depan atau galeri; baru dikirim bersama formnya. */
export function PhotoField({
  value,
  onChange,
  error,
}: {
  value: File | null;
  onChange: (file: File) => void;
  error?: string;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  async function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Reset agar memilih foto yang sama lagi tetap terbaca.
    event.target.value = "";
    if (!file) return;

    setBusy(true);
    setLocalError(null);
    const photo = await compressImage(file);
    setBusy(false);
    if (!isProofMimeType(photo.type)) {
      setLocalError("Foto ini tidak bisa dibaca. Coba ambil foto langsung.");
      return;
    }
    if (photo.size > MAX_PROOF_IMAGE_BYTES) {
      setLocalError("Ukuran foto terlalu besar. Coba foto lain.");
      return;
    }
    setPreview(URL.createObjectURL(photo));
    onChange(photo);
  }

  const message = localError ?? error;
  return (
    <div data-field="photo">
      <p className="field-label">
        Foto diri<span className="ml-0.5 text-brand">*</span>
      </p>
      <div className="flex items-center gap-4">
        <span className="grid size-24 shrink-0 place-items-center overflow-hidden rounded-2xl border border-line bg-[#fffaf3] text-[#c9b5a3]">
          {busy ? (
            <LoaderCircle className="size-6 animate-spin text-brand" />
          ) : preview && value ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={preview}
              alt="Foto diri yang dipilih"
              className="size-full object-cover"
            />
          ) : (
            <UserRound className="size-9" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => cameraRef.current?.click()}
          >
            <Camera className="size-4" />
            Foto sekarang
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => galleryRef.current?.click()}
          >
            <ImagePlus className="size-4" />
            Pilih dari galeri
          </Button>
        </div>
      </div>
      {message ? (
        <p className="field-error">{message}</p>
      ) : (
        <p className="field-hint">Wajah terlihat jelas dan menghadap kamera.</p>
      )}
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="user"
        hidden
        onChange={handleChange}
      />
      <input
        ref={galleryRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleChange}
      />
    </div>
  );
}
