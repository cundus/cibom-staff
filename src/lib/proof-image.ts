/**
 * Konstanta & validasi murni untuk foto bukti (tanpa akses Node/DB) sehingga
 * aman diimpor dari Server Component, Route Handler, maupun Client Component.
 *
 * Implementasi penyimpanan ada di `@/lib/storage`; modul ini sengaja dipisah
 * agar komponen upload di browser tidak ikut membundel `node:fs`/`node:crypto`.
 */

export const PROOF_FOLDERS = [
  "qris",
  "expenses",
  "purchases",
  "employees",
  "attendance",
  "misc",
] as const;

export type ProofFolder = (typeof PROOF_FOLDERS)[number];

export const DEFAULT_PROOF_FOLDER: ProofFolder = "misc";

export const PROOF_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type ProofMimeType = (typeof PROOF_MIME_TYPES)[number];

/** Batas ukuran foto bukti setelah kompresi klien: 2 MB. */
export const MAX_PROOF_IMAGE_BYTES = 2 * 1024 * 1024;

export const MIME_TO_EXTENSION: Record<ProofMimeType, "jpg" | "png" | "webp"> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const EXTENSION_TO_MIME: Record<string, ProofMimeType> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

const PROOF_KEY_PATTERN = new RegExp(
  `^(?:${PROOF_FOLDERS.join("|")})/\\d{4}-(?:0[1-9]|1[0-2])/` +
    "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" +
    "\\.(?:jpg|png|webp)$",
);

export function isProofFolder(value: unknown): value is ProofFolder {
  return (
    typeof value === "string" &&
    (PROOF_FOLDERS as readonly string[]).includes(value)
  );
}

export function isProofMimeType(value: unknown): value is ProofMimeType {
  return (
    typeof value === "string" &&
    (PROOF_MIME_TYPES as readonly string[]).includes(value)
  );
}

function startsWithBytes(buffer: Uint8Array, bytes: readonly number[]) {
  if (buffer.byteLength < bytes.length) return false;
  return bytes.every((byte, index) => buffer[index] === byte);
}

/**
 * Deteksi tipe gambar sesungguhnya dari magic bytes. Dipakai untuk menolak
 * berkas yang MIME-nya diklaim gambar tetapi isinya bukan gambar.
 */
export function detectImageMimeType(
  buffer: Uint8Array,
): ProofMimeType | null {
  if (startsWithBytes(buffer, [0xff, 0xd8, 0xff])) return "image/jpeg";

  if (
    startsWithBytes(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return "image/png";
  }

  const riff = [0x52, 0x49, 0x46, 0x46]; // "RIFF"
  const webp = [0x57, 0x45, 0x42, 0x50]; // "WEBP"
  if (startsWithBytes(buffer, riff) && buffer.byteLength >= 12) {
    const isWebp = webp.every((byte, index) => buffer[8 + index] === byte);
    if (isWebp) return "image/webp";
  }

  return null;
}

/**
 * Key yang valid hanya berbentuk `<folder>/<yyyy-mm>/<uuid>.<ext>`.
 * Pemeriksaan eksplisit di bawah menolak path traversal, backslash, leading
 * slash, null byte, dan karakter ilegal sebelum regex dijalankan.
 */
export function isSafeProofKey(key: unknown): key is string {
  if (typeof key !== "string") return false;
  if (key.length === 0 || key.length > 200) return false;
  if (key.includes("\0")) return false;
  if (key.includes("\\")) return false;
  if (key.startsWith("/")) return false;
  if (key.includes("..")) return false;
  return PROOF_KEY_PATTERN.test(key);
}

/**
 * Key valid sekaligus berada di folder yang diharapkan. Dipakai service agar
 * foto QRIS tidak bisa dipakai sebagai struk pengeluaran (dan sebaliknya).
 */
export function isProofKeyInFolder(
  key: unknown,
  folder: ProofFolder,
): key is string {
  return isSafeProofKey(key) && key.startsWith(`${folder}/`);
}

export function proofFileUrl(key: string): string {
  return `/api/files/${key.split("/").map(encodeURIComponent).join("/")}`;
}

export function proofMimeTypeFromKey(key: string): ProofMimeType | null {
  const extension = key.slice(key.lastIndexOf(".") + 1).toLowerCase();
  return EXTENSION_TO_MIME[extension] ?? null;
}
