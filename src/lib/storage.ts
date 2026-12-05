import { createHash, randomUUID } from "node:crypto";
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
    }
  | {
      mode: "cloudinary";
      cloudName: string;
      apiKey: string;
      apiSecret: string;
      folderPrefix: string;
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
  const s3Provided = [endpoint, bucket, accessKeyId, secretAccessKey].filter(
    Boolean,
  ).length;

  if (s3Provided > 0) {
    if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
      throw new ServiceError(
        "Konfigurasi storage S3 tidak lengkap. Isi keempat variabel STORAGE_ENDPOINT, STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, dan STORAGE_SECRET_ACCESS_KEY.",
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

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  const cloudinaryProvided = [cloudName, apiKey, apiSecret].filter(
    Boolean,
  ).length;

  if (cloudinaryProvided > 0) {
    if (!cloudName || !apiKey || !apiSecret) {
      throw new ServiceError(
        "Konfigurasi Cloudinary tidak lengkap. Isi ketiga variabel CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, dan CLOUDINARY_API_SECRET.",
        500,
      );
    }

    const rawPrefix = (
      process.env.CLOUDINARY_FOLDER_PREFIX ?? "cibom-proofs"
    ).trim();
    const folderPrefix = rawPrefix.replace(/^\/+|\/+$/g, "");

    return {
      mode: "cloudinary",
      cloudName,
      apiKey,
      apiSecret,
      folderPrefix,
    };
  }

  if (process.env.NODE_ENV === "production") {
    throw new ServiceError(
      "Penyimpanan foto privat belum dikonfigurasi. Isi variabel S3 (STORAGE_*) atau Cloudinary (CLOUDINARY_*).",
      500,
    );
  }
  return { mode: "local" };
}

/**
 * Hitung signature SHA-1 resmi Cloudinary dari parameter yang diurutkan
 * alfabetis (`k1=v1&k2=v2<apiSecret>`). Diekspor untuk unit test.
 */
export function signCloudinaryParams(
  params: Record<string, string>,
  apiSecret: string,
): string {
  const payload = Object.keys(params)
    .filter((k) => params[k] !== "")
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("&");
  return createHash("sha1")
    .update(`${payload}${apiSecret}`)
    .digest("hex");
}

function cloudinaryAssetForKey(
  key: string,
  folderPrefix: string,
): { publicId: string; format: string } {
  const dot = key.lastIndexOf(".");
  const baseId = dot >= 0 ? key.slice(0, dot) : key;
  const format = dot >= 0 ? key.slice(dot + 1) : "jpg";
  const publicId = folderPrefix ? `${folderPrefix}/${baseId}` : baseId;
  return { publicId, format };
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

  if (config.mode === "cloudinary") {
    try {
      const { publicId } = cloudinaryAssetForKey(key, config.folderPrefix);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signedParams: Record<string, string> = {
        overwrite: "false",
        public_id: publicId,
        timestamp,
        type: "authenticated",
      };
      const signature = signCloudinaryParams(signedParams, config.apiSecret);
      const form = new FormData();
      form.append(
        "file",
        new Blob([buffer], { type: validated.mimeType }),
        path.posix.basename(key),
      );
      form.append("api_key", config.apiKey);
      form.append("signature", signature);
      for (const [k, v] of Object.entries(signedParams)) {
        form.append(k, v);
      }

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/upload`,
        { method: "POST", body: form },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Cloudinary upload HTTP ${res.status}: ${body}`);
      }
    } catch (error) {
      storageUnavailable("mengunggah", error);
    }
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

  if (config.mode === "cloudinary") {
    try {
      const { publicId, format } = cloudinaryAssetForKey(
        key,
        config.folderPrefix,
      );
      const nowSec = Math.floor(Date.now() / 1000);
      const signedParams: Record<string, string> = {
        expires_at: String(nowSec + 60),
        format,
        public_id: publicId,
        timestamp: String(nowSec),
        type: "authenticated",
      };
      const signature = signCloudinaryParams(signedParams, config.apiSecret);
      const query = new URLSearchParams({
        ...signedParams,
        api_key: config.apiKey,
        signature,
      });

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/download?${query.toString()}`,
        { method: "GET" },
      );
      if (res.status === 404) return null;
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Cloudinary download HTTP ${res.status}: ${body}`);
      }
      const bytes = new Uint8Array(await res.arrayBuffer());
      return {
        buffer: Buffer.from(bytes),
        mimeType,
        size: bytes.byteLength,
      };
    } catch (error) {
      storageUnavailable("membaca", error);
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

  if (config.mode === "cloudinary") {
    try {
      const { publicId } = cloudinaryAssetForKey(key, config.folderPrefix);
      const timestamp = String(Math.floor(Date.now() / 1000));
      const signedParams: Record<string, string> = {
        invalidate: "true",
        public_id: publicId,
        timestamp,
        type: "authenticated",
      };
      const signature = signCloudinaryParams(signedParams, config.apiSecret);
      const form = new FormData();
      form.append("api_key", config.apiKey);
      form.append("signature", signature);
      for (const [k, v] of Object.entries(signedParams)) {
        form.append(k, v);
      }

      const res = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudName)}/image/destroy`,
        { method: "POST", body: form },
      );
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`Cloudinary destroy HTTP ${res.status}: ${body}`);
      }
    } catch (error) {
      storageUnavailable("menghapus", error);
    }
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
