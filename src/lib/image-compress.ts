"use client";

import type { ProofMimeType } from "@/lib/proof-image";

export const IMAGE_COMPRESS_MAX_EDGE = 1280;
export const IMAGE_COMPRESS_QUALITY = 0.75;

export type CompressImageOptions = {
  /** Sisi terpanjang maksimal, default 1280px. */
  maxEdge?: number;
  /** Kualitas WebP/JPEG 0–1, default 0.75. */
  quality?: number;
};

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.decoding = "async";
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Gambar tidak dapat dibaca."));
    };
    image.src = url;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  type: ProofMimeType,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality);
  });
}

function replaceExtension(filename: string, extension: string) {
  const base = filename.replace(/\.[^.]+$/, "") || "foto";
  return `${base}.${extension}`;
}

/**
 * Kompres foto di browser sebelum diunggah. Sisi terpanjang dibatasi 1280px,
 * lalu dicoba WebP kualitas 0.75; bila browser tidak mendukung WebP, jatuh ke
 * JPEG 0.75. Bila hasilnya tidak lebih kecil (atau canvas tidak tersedia),
 * berkas asli dikembalikan agar upload tetap berjalan.
 */
export async function compressImage(
  file: File,
  options: CompressImageOptions = {},
): Promise<File> {
  if (typeof document === "undefined") return file;
  if (!file.type.startsWith("image/")) return file;

  const maxEdge =
    Number.isFinite(options.maxEdge) && (options.maxEdge ?? 0) > 0
      ? Math.floor(options.maxEdge as number)
      : IMAGE_COMPRESS_MAX_EDGE;
  const quality =
    typeof options.quality === "number" &&
    options.quality > 0 &&
    options.quality <= 1
      ? options.quality
      : IMAGE_COMPRESS_QUALITY;

  let image: HTMLImageElement;
  try {
    image = await loadImage(file);
  } catch {
    return file;
  }

  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) return file;

  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  if (!context) return file;

  // Latar putih mencegah area transparan menjadi hitam bila fallback ke JPEG.
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, targetWidth, targetHeight);
  context.drawImage(image, 0, 0, targetWidth, targetHeight);

  let blob = await canvasToBlob(canvas, "image/webp", quality);
  if (!blob || blob.type !== "image/webp") {
    blob = await canvasToBlob(canvas, "image/jpeg", quality);
  }
  if (!blob || blob.size === 0 || blob.size >= file.size) return file;

  const extension = blob.type === "image/webp" ? "webp" : "jpg";
  return new File([blob], replaceExtension(file.name, extension), {
    type: blob.type,
    lastModified: Date.now(),
  });
}
