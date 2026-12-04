"use client";

import { useState } from "react";
import { ImageIcon, Maximize2 } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/format";
import { proofFileUrl } from "@/lib/proof-image";

type ProofThumbnailProps = {
  photoKey: string | null | undefined;
  /** Judul modal & label aksesibilitas, mis. "Foto bukti QRIS". */
  label?: string;
  className?: string;
  size?: "sm" | "md";
};

/**
 * Thumbnail foto bukti privat yang bisa diketuk untuk membuka lightbox. Key
 * berasal dari `qris_photo_key`/`receipt_photo_key`; gambar selalu diambil dari
 * endpoint terproteksi `/api/files/[...key]`.
 */
export function ProofThumbnail({
  photoKey,
  label = "Foto bukti",
  className,
  size = "sm",
}: ProofThumbnailProps) {
  const [open, setOpen] = useState(false);
  if (!photoKey) return null;

  const src = proofFileUrl(photoKey);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Lihat ${label.toLowerCase()} ukuran penuh`}
        className={cn(
          "group relative shrink-0 overflow-hidden rounded-xl border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
          size === "sm" ? "size-11" : "size-16",
          className,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={label}
          className="size-full object-cover"
          loading="lazy"
        />
        <span className="absolute inset-0 grid place-items-center bg-espresso/0 text-white opacity-0 transition group-hover:bg-espresso/40 group-hover:opacity-100">
          <Maximize2 className="size-3.5" />
        </span>
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        description="Foto bukti privat. Hanya bisa diakses oleh pengguna yang sudah login."
        size="lg"
      >
        <div className="space-y-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={src}
            alt={label}
            className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-xl object-contain"
          />
          <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
            <ImageIcon className="size-3.5" />
            Ketuk area luar atau tekan Esc untuk menutup.
          </p>
        </div>
      </Modal>
    </>
  );
}
