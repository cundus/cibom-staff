// Unit test fondasi storage foto bukti (H01). Tidak butuh DB/cloud:
// node --env-file=.env --import tsx --test tests/storage.test.ts
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { rm, rmdir, stat } from "node:fs/promises";
import path from "node:path";
import {
  LOCAL_PROOF_STORAGE_DIR,
  MAX_PROOF_IMAGE_BYTES,
  createProofKey,
  deleteProofObject,
  getProofObject,
  isSafeProofKey,
  signCloudinaryParams,
  uploadProofImage,
  validateProofUpload,
  type ProofMimeType,
} from "../src/lib/storage";
import { ServiceError } from "../src/services/errors";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
const PNG = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00,
]);
const WEBP = Buffer.concat([
  Buffer.from("RIFF"),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from("WEBP"),
]);

const VALID_FILES: Record<ProofMimeType, Buffer> = {
  "image/jpeg": JPEG,
  "image/png": PNG,
  "image/webp": WEBP,
};

const STORAGE_ENV_KEYS = [
  "STORAGE_ENDPOINT",
  "STORAGE_BUCKET",
  "STORAGE_ACCESS_KEY_ID",
  "STORAGE_SECRET_ACCESS_KEY",
  "STORAGE_REGION",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET",
  "CLOUDINARY_FOLDER_PREFIX",
] as const;

function statusIs(status: number) {
  return (error: unknown) =>
    error instanceof ServiceError && error.status === status;
}

function clearStorageEnv() {
  const saved = new Map<string, string | undefined>();
  for (const key of STORAGE_ENV_KEYS) {
    saved.set(key, process.env[key]);
    delete process.env[key];
  }
  return () => {
    for (const key of STORAGE_ENV_KEYS) {
      const value = saved.get(key);
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  };
}

function setNodeEnv(value: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = value;
}

/** Hapus berkas uji lalu folder kosong induknya (tanpa menyentuh berkas lain). */
async function cleanupKey(key: string) {
  const parts = key.split("/");
  await rm(path.join(LOCAL_PROOF_STORAGE_DIR, ...parts), { force: true });

  for (let depth = parts.length - 1; depth >= 1; depth -= 1) {
    try {
      await rmdir(path.join(LOCAL_PROOF_STORAGE_DIR, ...parts.slice(0, depth)));
    } catch {
      return;
    }
  }
  // Bersihkan `.storage/` bila kosong; abaikan bila masih ada data dev lain.
  await rmdir(LOCAL_PROOF_STORAGE_DIR).catch(() => undefined);
}

test("validateProofUpload menerima JPG/PNG/WebP asli dan folder allowlist", () => {
  for (const mimeType of Object.keys(VALID_FILES) as ProofMimeType[]) {
    const buffer = VALID_FILES[mimeType];

    const defaulted = validateProofUpload({ buffer, mimeType });
    assert.equal(defaulted.folder, "misc");
    assert.equal(defaulted.mimeType, mimeType);
    assert.equal(defaulted.size, buffer.byteLength);

    const explicit = validateProofUpload({
      buffer,
      mimeType,
      folder: "qris",
    });
    assert.equal(explicit.folder, "qris");
  }
});

test("validateProofUpload menolak MIME palsu, magic bytes salah, dan berkas kosong", () => {
  assert.throws(
    () => validateProofUpload({ buffer: JPEG, mimeType: "text/plain" }),
    statusIs(400),
  );
  assert.throws(
    () => validateProofUpload({ buffer: JPEG, mimeType: "image/gif" }),
    statusIs(400),
  );

  // MIME diklaim PNG, isinya JPEG.
  assert.throws(
    () => validateProofUpload({ buffer: JPEG, mimeType: "image/png" }),
    statusIs(400),
  );
  // MIME diklaim JPEG, isinya PNG.
  assert.throws(
    () => validateProofUpload({ buffer: PNG, mimeType: "image/jpeg" }),
    statusIs(400),
  );
  // Bukan gambar sama sekali.
  assert.throws(
    () =>
      validateProofUpload({
        buffer: Buffer.from("bukan gambar"),
        mimeType: "image/png",
      }),
    statusIs(400),
  );
  assert.throws(
    () => validateProofUpload({ buffer: Buffer.alloc(0), mimeType: "image/png" }),
    statusIs(400),
  );
});

test("validateProofUpload menolak berkas di atas 2 MB", () => {
  const tooLarge = Buffer.concat([
    JPEG,
    Buffer.alloc(MAX_PROOF_IMAGE_BYTES - JPEG.byteLength + 1),
  ]);
  assert.equal(tooLarge.byteLength, MAX_PROOF_IMAGE_BYTES + 1);
  assert.throws(
    () => validateProofUpload({ buffer: tooLarge, mimeType: "image/jpeg" }),
    statusIs(400),
  );
});

test("validateProofUpload menolak folder di luar allowlist", () => {
  for (const folder of ["secrets", "../qris", "qris/2026-12", "QRIS"]) {
    assert.throws(
      () => validateProofUpload({ buffer: JPEG, mimeType: "image/jpeg", folder }),
      statusIs(400),
      `folder ${folder} harus ditolak`,
    );
  }
});

test("key acak berbentuk <folder>/<yyyy-mm>/<uuid>.<ext> dan lolos validasi", () => {
  const now = new Date("2026-12-04T10:00:00+07:00");
  for (const folder of ["qris", "expenses", "misc"] as const) {
    for (const mimeType of Object.keys(VALID_FILES) as ProofMimeType[]) {
      const key = createProofKey(folder, mimeType, now);
      assert.match(
        key,
        new RegExp(
          `^${folder}/2026-12/[0-9a-f-]{36}\\.(jpg|png|webp)$`,
        ),
      );
      assert.equal(isSafeProofKey(key), true, key);
    }
  }

  const first = createProofKey("misc", "image/jpeg", now);
  const second = createProofKey("misc", "image/jpeg", now);
  assert.notEqual(first, second, "key harus unik");
});

test("isSafeProofKey menolak path traversal dan karakter ilegal", async () => {
  const uuid = "123e4567-e89b-12d3-a456-426614174000";

  assert.equal(isSafeProofKey(`qris/2026-12/${uuid}.png`), true);

  const invalid = [
    "../qris/2026-12/x.png",
    "qris/../../etc/passwd",
    `qris\\2026-12\\${uuid}.png`,
    `..\\qris\\2026-12\\${uuid}.png`,
    `%2e%2e/qris/2026-12/${uuid}.png`,
    `/qris/2026-12/${uuid}.png`,
    `qris/2026-12/${uuid}.png\0.jpg`,
    `qris/2026-12/${uuid}.gif`,
    `qris/2026-13/${uuid}.png`,
    `qris/2026-12/${uuid.toUpperCase()}.png`,
    `lain/2026-12/${uuid}.png`,
    "",
  ];
  for (const key of invalid) {
    assert.equal(isSafeProofKey(key), false, `harus ditolak: ${key}`);
  }

  await assert.rejects(
    () => getProofObject("../qris/2026-12/x.png"),
    statusIs(400),
  );
  await assert.rejects(
    () => deleteProofObject(`..\\qris\\2026-12\\${uuid}.png`),
    statusIs(400),
  );
});

test("fallback lokal: upload → get → delete bekerja dan dibersihkan", async () => {
  const restoreEnv = clearStorageEnv();
  const previousNodeEnv = process.env.NODE_ENV;
  setNodeEnv("test");
  let key: string | null = null;

  try {
    const uploaded = await uploadProofImage({
      buffer: JPEG,
      mimeType: "image/jpeg",
      folder: "expenses",
    });
    key = uploaded.key;

    assert.equal(uploaded.mimeType, "image/jpeg");
    assert.equal(uploaded.size, JPEG.byteLength);
    assert.equal(uploaded.key.startsWith("expenses/"), true);

    const storedPath = path.join(
      LOCAL_PROOF_STORAGE_DIR,
      ...uploaded.key.split("/"),
    );
    const stored = await stat(storedPath);
    assert.equal(stored.size, JPEG.byteLength);

    const fetched = await getProofObject(uploaded.key);
    assert.ok(fetched);
    assert.equal(fetched.mimeType, "image/jpeg");
    assert.equal(fetched.size, JPEG.byteLength);
    assert.deepEqual(fetched.buffer, JPEG);

    await deleteProofObject(uploaded.key);
    assert.equal(await getProofObject(uploaded.key), null);
  } finally {
    if (key) await cleanupKey(key);
    setNodeEnv(previousNodeEnv);
    restoreEnv();
  }
});

test("production tanpa env S3 menolak fallback disk lokal", async () => {
  const restoreEnv = clearStorageEnv();
  const previousNodeEnv = process.env.NODE_ENV;
  setNodeEnv("production");

  try {
    await assert.rejects(
      () =>
        uploadProofImage({
          buffer: JPEG,
          mimeType: "image/jpeg",
          folder: "misc",
        }),
      statusIs(500),
    );
  } finally {
    setNodeEnv(previousNodeEnv);
    restoreEnv();
  }
});

test("konfigurasi S3 sebagian ditolak, tidak diam-diam memakai disk lokal", async () => {
  const restoreEnv = clearStorageEnv();
  process.env.STORAGE_ENDPOINT = "https://example.r2.cloudflarestorage.com";

  try {
    await assert.rejects(
      () =>
        uploadProofImage({
          buffer: JPEG,
          mimeType: "image/jpeg",
          folder: "misc",
        }),
      statusIs(500),
    );
  } finally {
    restoreEnv();
  }
});

test("signCloudinaryParams menyortir parameter alfabetis dan menghasilkan SHA-1 hex", () => {
  const sig = signCloudinaryParams(
    {
      timestamp: "1700000000",
      public_id: "cibom-proofs/qris/2026-12/abc",
      type: "authenticated",
      empty: "",
    },
    "my_secret",
  );
  const expected = createHash("sha1")
    .update(
      "public_id=cibom-proofs/qris/2026-12/abc&timestamp=1700000000&type=authenticatedmy_secret",
    )
    .digest("hex");
  assert.equal(sig, expected);
});

test("konfigurasi Cloudinary sebagian ditolak, tidak diam-diam memakai disk lokal", async () => {
  const restoreEnv = clearStorageEnv();
  process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";

  try {
    await assert.rejects(
      () =>
        uploadProofImage({
          buffer: JPEG,
          mimeType: "image/jpeg",
          folder: "misc",
        }),
      statusIs(500),
    );
  } finally {
    restoreEnv();
  }
});

test("Cloudinary mode privat: upload → get → 404 → delete memakai type=authenticated", async () => {
  const restoreEnv = clearStorageEnv();
  const originalFetch = globalThis.fetch;
  process.env.CLOUDINARY_CLOUD_NAME = "demo-cloud";
  process.env.CLOUDINARY_API_KEY = "123456";
  process.env.CLOUDINARY_API_SECRET = "secret_key";
  process.env.CLOUDINARY_FOLDER_PREFIX = "cibom-test";

  const calls: Array<{ url: string; method: string; body?: FormData }> = [];
  let deleted = false;

  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? "GET";
    calls.push({
      url,
      method,
      body: init?.body instanceof FormData ? init.body : undefined,
    });

    if (url.includes("/image/upload")) {
      return new Response(JSON.stringify({ result: "ok" }), { status: 200 });
    }
    if (url.includes("/image/download")) {
      if (deleted) return new Response("Not Found", { status: 404 });
      return new Response(JPEG, {
        status: 200,
        headers: { "Content-Type": "image/jpeg" },
      });
    }
    if (url.includes("/image/destroy")) {
      deleted = true;
      return new Response(JSON.stringify({ result: "ok" }), { status: 200 });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }) as typeof fetch;

  try {
    const uploaded = await uploadProofImage({
      buffer: JPEG,
      mimeType: "image/jpeg",
      folder: "qris",
    });
    assert.equal(uploaded.mimeType, "image/jpeg");
    assert.equal(uploaded.size, JPEG.byteLength);

    const uploadCall = calls[0];
    assert.equal(
      uploadCall.url,
      "https://api.cloudinary.com/v1_1/demo-cloud/image/upload",
    );
    assert.equal(uploadCall.body?.get("type"), "authenticated");
    assert.equal(uploadCall.body?.get("api_key"), "123456");
    assert.match(
      String(uploadCall.body?.get("public_id")),
      /^cibom-test\/qris\/2026-\d{2}\/[0-9a-f-]{36}$/,
    );

    const fetched = await getProofObject(uploaded.key);
    assert.ok(fetched);
    assert.deepEqual(fetched.buffer, JPEG);
    assert.match(calls[1].url, /\/v1_1\/demo-cloud\/image\/download\?/);
    assert.match(calls[1].url, /type=authenticated/);
    assert.match(calls[1].url, /format=jpg/);

    await deleteProofObject(uploaded.key);
    assert.equal(
      calls[2].url,
      "https://api.cloudinary.com/v1_1/demo-cloud/image/destroy",
    );
    assert.equal(calls[2].body?.get("type"), "authenticated");

    const afterDelete = await getProofObject(uploaded.key);
    assert.equal(afterDelete, null);
  } finally {
    globalThis.fetch = originalFetch;
    restoreEnv();
  }
});
