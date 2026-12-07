"use client";

import { useState } from "react";
import { ImageIcon, ImageOff, Maximize2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/format";
import { proofFileUrl } from "@/lib/proof-image";

type ProofThumbnailProps = {
  photoKey: string | null | undefined;
  /** Judul modal & label aksesibilitas, mis. "Foto bukti QRIS". */
  label?: string;
  className?: string;
  size?: "sm" | "md";
  /** Tampilkan teks "Lihat foto" di sebelah thumbnail agar mudah dikenali di tabel. */
  showLabel?: boolean;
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
  showLabel = false,
}: ProofThumbnailProps) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  if (!photoKey) return null;

  const baseSrc = proofFileUrl(photoKey);
  const src = retryCount > 0 ? `${baseSrc}?retry=${retryCount}` : baseSrc;

  function retryLoad() {
    setFailed(false);
    setRetryCount((count) => count + 1);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Lihat ${label.toLowerCase()} ukuran penuh`}
        className={cn(
          showLabel
            ? "group inline-flex items-center gap-2 rounded-xl border border-line bg-white p-1 pr-2.5 text-left transition hover:border-brand/50 hover:bg-[#fffaf3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            : cn(
                "group relative shrink-0 overflow-hidden rounded-xl border border-line bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
                size === "sm" ? "size-11" : "size-16",
              ),
          className,
        )}
      >
        <span
          className={cn(
            "relative grid shrink-0 place-items-center overflow-hidden rounded-lg bg-[#f7efe6]",
            showLabel
              ? size === "sm"
                ? "size-9"
                : "size-12"
              : "size-full rounded-none",
          )}
        >
          {failed ? (
            <ImageOff className="size-4 text-berry" />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={label}
                className="size-full object-cover"
                loading="lazy"
                onError={() => setFailed(true)}
              />
              <span className="absolute inset-0 grid place-items-center bg-espresso/0 text-white opacity-0 transition group-hover:bg-espresso/40 group-hover:opacity-100">
                <Maximize2 className="size-3.5" />
              </span>
            </>
          )}
        </span>
        {showLabel ? (
          <span className="text-xs font-semibold text-ink">
            {failed ? "Gagal muat foto" : "Lihat foto"}
          </span>
        ) : null}
      </button>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={label}
        description="Foto bukti privat. Hanya bisa diakses oleh pengguna yang sudah login."
        size="lg"
      >
        <div className="space-y-3">
          {failed ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-[#fffaf3] px-4 py-10 text-center">
              <span className="grid size-11 place-items-center rounded-xl bg-berry-soft text-berry">
                <ImageOff className="size-5" />
              </span>
              <div>
                <p className="text-sm font-bold text-ink">
                  Foto bukti gagal dimuat
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Periksa koneksi atau coba muat ulang gambar.
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={retryLoad}>
                <RotateCw className="size-3.5" />
                Coba lagi
              </Button>
            </div>
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={src}
                alt={label}
                onError={() => setFailed(true)}
                className="mx-auto max-h-[70dvh] w-auto max-w-full rounded-xl object-contain"
              />
              <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
                <ImageIcon className="size-3.5" />
                Ketuk area luar atau tekan Esc untuk menutup.
              </p>
            </>
          )}
        </div>
      </Modal>
    </>
  );
}
