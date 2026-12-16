import { createECDH, hkdfSync } from "node:crypto";
import { WebPushError, sendNotification } from "web-push";

/** Orde kurva P-256; kunci privat harus di antara 1 dan nilai ini. */
const P256_ORDER = BigInt(
  "0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551",
);
/** Permintaan barang sudah basi lewat sehari, jadi tidak perlu dikirim lagi. */
const TTL_SECONDS = 24 * 60 * 60;
const TIMEOUT_MS = 10_000;

/**
 * Pasangan kunci pengirim notifikasi (VAPID). Diturunkan dari `SESSION_SECRET`
 * agar tidak perlu rahasia baru di server. Bila `SESSION_SECRET` diganti, semua
 * orang login ulang dan perangkatnya otomatis didaftarkan lagi saat itu.
 */
export function vapidKeys(secret = process.env.SESSION_SECRET) {
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET must be at least 32 characters");
  }
  const seed = Buffer.from(
    hkdfSync("sha256", secret, "", "cibom-web-push-vapid-v1", 48),
  );
  const scalar =
    (BigInt(`0x${seed.toString("hex")}`) % (P256_ORDER - BigInt(1))) +
    BigInt(1);
  const privateKey = Buffer.from(scalar.toString(16).padStart(64, "0"), "hex");
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(privateKey);
  return {
    publicKey: ecdh.getPublicKey().toString("base64url"),
    privateKey: privateKey.toString("base64url"),
  };
}

export type PushDevice = { endpoint: string; p256dh: string; auth: string };

export type PushPayload = {
  title: string;
  body: string;
  /** Alamat halaman di aplikasi ini, diawali `/`. */
  url: string;
  /** Notifikasi dengan tag yang sama saling menggantikan. */
  tag: string;
};

/**
 * Kirim satu notifikasi. `gone` berarti izinnya sudah dicabut di perangkat itu
 * sehingga langganannya boleh dihapus.
 */
export async function sendPush(
  device: PushDevice,
  payload: PushPayload,
): Promise<"sent" | "gone" | "failed"> {
  try {
    await sendNotification(
      {
        endpoint: device.endpoint,
        keys: { p256dh: device.p256dh, auth: device.auth },
      },
      JSON.stringify(payload),
      {
        vapidDetails: {
          subject: "https://cibom-staff.vercel.app",
          ...vapidKeys(),
        },
        TTL: TTL_SECONDS,
        urgency: "high",
        timeout: TIMEOUT_MS,
      },
    );
    return "sent";
  } catch (error) {
    if (error instanceof WebPushError) {
      if (error.statusCode === 404 || error.statusCode === 410) return "gone";
      // Endpoint adalah alamat rahasia, jadi yang dicatat hanya jawabannya.
      console.error("[CIBOM push]", error.statusCode, error.body);
    } else {
      console.error("[CIBOM push]", error);
    }
    return "failed";
  }
}
