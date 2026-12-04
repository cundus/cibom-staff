import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { jakartaDateKey } from "@/lib/format";
import {
  DEFAULT_PROOF_FOLDER,
  MAX_PROOF_IMAGE_BYTES,
  MIME_TO_EXTENSION,
  PROOF_FOLDERS,
  detectImageMimeType,
  isProofFolder,
  isProofMimeType,
  isSafeProofKey,
  proofMimeTypeFromKey,
  type ProofFolder,
  type ProofMimeType,
} from "./proof-image";
import { ServiceError } from "@/services/errors";

export {
  DEFAULT_PROOF_FOLDER,
  MAX_PROOF_IMAGE_BYTES,
  PROOF_FOLDERS,
  PROOF_MIME_TYPES,
  detectImageMimeType,
  isProofFolder,
  isProofMimeType,
  isSafeProofKey,
  proofMimeTypeFromKey,
} from "./proof-image";
export type { ProofFolder, ProofMimeType } from "./proof-image";

/** Folder fallback development. Di production folder ini tidak dipakai. */
export const LOCAL_PROOF_STORAGE_DIR = path.join(process.cwd(), ".storage");

export type ProofUploadInput = {
  buffer: Uint8Array;
  mimeType: string;
  folder?: string;
  /**
   * Nama asli berkas dari klien. Tidak dipakai untuk menyusun key (key selalu
   * acak demi keamanan); disediakan agar pemanggil bisa meneruskan metadata.
   */
  filename?: string;
};

export type ProofUploadResult = {
  key: string;
  mimeType: ProofMimeType;
  size: number;
};

export type ProofObject = {
  buffer: Buffer;
  mimeType: ProofMimeType;
  size: number;
};

type StorageConfig =
  | { mode: "local" }
  | {
      mode: "s3";
      endpoint: string;
      bucket: string;
      accessKeyId: string;
      secretAccessKey: string;
      region: string;
    };

function assertProofFolder(value: unknown): ProofFolder {
  if (!isProofFolder(value)) {
    throw new ServiceError(
      `Folder foto bukti tidak valid. Pilihan: ${PROOF_FOLDERS.join(", ")}.`,
      400,
    );
  }
  return value;
}

export function assertSafeProofKey(key: unknown): asserts key is string {
  if (!isSafeProofKey(key)) {
    throw new ServiceError("Kunci berkas foto tidak valid.", 400);
  }
}

/**
 * Validasi ketat berkas sebelum disimpan. Diekspor agar bisa diuji langsung
 * tanpa menyentuh filesystem/cloud.
 */
export function validateProofUpload(input: {
  buffer: Uint8Array;
  mimeType: string;
  folder?: string;
}): { folder: ProofFolder; mimeType: ProofMimeType; size: number } {
  if (!(input.buffer instanceof Uint8Array)) {
    throw new ServiceError("Berkas foto tidak valid.", 400);
  }

  const size = input.buffer.byteLength;
  if (size <= 0) {
    throw new ServiceError("Berkas foto kosong.", 400);
  }
  if (size > MAX_PROOF_IMAGE_BYTES) {
    throw new ServiceError(
      "Ukuran foto bukti maksimal 2 MB setelah kompresi.",
      400,
    );
  }

  if (!isProofMimeType(input.mimeType)) {
    throw new ServiceError(
      "Format foto harus JPG, PNG, atau WebP.",
      400,
    );
  }

  const detected = detectImageMimeType(input.buffer);
  if (detected !== input.mimeType) {
    throw new ServiceError(
      "Isi berkas tidak cocok dengan format gambar yang dikirim.",
      400,
    );
  }

  return {
    folder:
      input.folder === undefined || input.folder === ""
        ? DEFAULT_PROOF_FOLDER
        : assertProofFolder(input.folder),
    mimeType: input.mimeType,
    size,
  };
}

/**
 * Key acak aman: `<folder>/<yyyy-mm>/<uuid>.<ext>`. Bulan memakai zona waktu
 * Jakarta agar konsisten dengan tanggal operasional aplikasi.
 */
export function createProofKey(
  folder: ProofFolder,
  mimeType: ProofMimeType,
  now: Date = new Date(),
): string {
  const month = jakartaDateKey(now).slice(0, 7);
  return `${folder}/${month}/${randomUUID()}.${MIME_TO_EXTENSION[mimeType]}`;
}

function getStorageConfig(): StorageConfig {
  const endpoint = process.env.STORAGE_ENDPOINT?.trim();
  const bucket = process.env.STORAGE_BUCKET?.trim();
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY?.trim();
  const values = [endpoint, bucket, accessKeyId, secretAccessKey];
  const provided = values.filter(Boolean).length;

  if (provided === 0) {
    if (process.env.NODE_ENV === "production") {
      throw new ServiceError(
        "Penyimpanan foto privat belum dikonfigurasi. Isi STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, dan STORAGE_SECRET_ACCESS_KEY.",
        500,
      );
    }
    return { mode: "local" };
  }

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new ServiceError(
      "Konfigurasi storage tidak lengkap. Isi keempat variabel STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, dan STORAGE_SECRET_ACCESS_KEY.",
      500,
    );
  }

  return {
    mode: "s3",
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.STORAGE_REGION?.trim() || "auto",
  };
}

let s3ClientPromise: Promise<import("@aws-sdk/client-s3").S3Client> | null =
  null;
let s3ClientConfigKey = "";

async function getS3Client(config: Extract<StorageConfig, { mode: "s3" }>) {
  const configKey = `${config.endpoint}|${config.region}|${config.accessKeyId}|${config.bucket}`;
  if (!s3ClientPromise || s3ClientConfigKey !== configKey) {
    s3ClientConfigKey = configKey;
    s3ClientPromise = import("@aws-sdk/client-s3").then(
      ({ S3Client }) =>
        new S3Client({
          endpoint: config.endpoint,
          region: config.region,
          credentials: {
            accessKeyId: config.accessKeyId,
            secretAccessKey: config.secretAccessKey,
          },
        }),
    );
  }
  return s3ClientPromise;
}

function localPathFor(key: string) {
  const root = path.resolve(LOCAL_PROOF_STORAGE_DIR);
  const resolved = path.resolve(root, ...key.split("/"));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new ServiceError("Kunci berkas foto tidak valid.", 400);
  }
  return resolved;
}

function isNotFoundError(error: unknown) {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    name?: string;
    Code?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    candidate.name === "NoSuchKey" ||
    candidate.name === "NotFound" ||
    candidate.Code === "NoSuchKey" ||
    candidate.$metadata?.httpStatusCode === 404
  );
}

function storageUnavailable(action: string, error: unknown): never {
  console.error(`[STORAGE] Gagal ${action} foto bukti`, error);
  throw new ServiceError(
    "Penyimpanan foto bukti sedang tidak tersedia. Coba lagi sebentar.",
    502,
  );
}

export async function uploadProofImage(
  input: ProofUploadInput,
): Promise<ProofUploadResult> {
  const validated = validateProofUpload(input);
  const key = createProofKey(validated.folder, validated.mimeType);
  const buffer = Buffer.from(input.buffer);
  const config = getStorageConfig();

  if (config.mode === "local") {
    const target = localPathFor(key);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, buffer);
    return { key, mimeType: validated.mimeType, size: buffer.byteLength };
  }

  try {
    const { PutObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await getS3Client(config);
    await client.send(
      new PutObjectCommand({
        Bucket: config.bucket,
        Key: key,
        Body: buffer,
        ContentType: validated.mimeType,
        ContentLength: buffer.byteLength,
        CacheControl: "private, max-age=3600",
      }),
    );
  } catch (error) {
    storageUnavailable("mengunggah", error);
  }

  return { key, mimeType: validated.mimeType, size: buffer.byteLength };
}

export async function getProofObject(
  key: string,
): Promise<ProofObject | null> {
  assertSafeProofKey(key);
  const mimeType = proofMimeTypeFromKey(key);
  if (!mimeType) {
    throw new ServiceError("Kunci berkas foto tidak valid.", 400);
  }

  const config = getStorageConfig();

  if (config.mode === "local") {
    try {
      const buffer = await readFile(localPathFor(key));
      return { buffer, mimeType, size: buffer.byteLength };
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        (error as NodeJS.ErrnoException).code === "ENOENT"
      ) {
        return null;
      }
      throw error;
    }
  }

  try {
    const { GetObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await getS3Client(config);
    const result = await client.send(
      new GetObjectCommand({
        Bucket: config.bucket,
        Key: key,
      }),
    );
    if (!result.Body) return null;
    const bytes = await result.Body.transformToByteArray();
    return {
      buffer: Buffer.from(bytes),
      mimeType,
      size: bytes.byteLength,
    };
  } catch (error) {
    if (isNotFoundError(error)) return null;
    storageUnavailable("membaca", error);
  }
}

export async function deleteProofObject(key: string): Promise<void> {
  assertSafeProofKey(key);
  const config = getStorageConfig();

  if (config.mode === "local") {
    await rm(localPathFor(key), { force: true });
    return;
  }

  try {
    const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
    const client = await getS3Client(config);
    await client.send(
      new DeleteObjectCommand({
        Bucket: config.bucket,
        Key: key,
      }),
    );
  } catch (error) {
    storageUnavailable("menghapus", error);
  }
}
