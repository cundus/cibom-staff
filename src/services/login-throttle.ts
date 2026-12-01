import { and, count, eq, gt, inArray, lt } from "drizzle-orm";
import { db } from "@/db";
import { loginAttempts } from "@/db/schema";
import { ServiceError } from "./errors";

const WINDOW_MS = 15 * 60 * 1000;
/** Gagal per akun (identifier) dalam satu jendela waktu. */
const MAX_PER_IDENTIFIER = 5;
/** Gagal per IP; lebih longgar karena satu outlet bisa berbagi IP. */
const MAX_PER_IP = 20;
/** Catatan yang lebih tua dari ini dihapus saat ada login gagal baru. */
const RETENTION_MS = 24 * 60 * 60 * 1000;

export type ThrottleKeys = { identifier: string; ip: string | null };

function keysFor({ identifier, ip }: ThrottleKeys) {
  return {
    id: `id:${identifier.trim().toLowerCase()}`,
    ip: ip ? `ip:${ip}` : null,
  };
}

/** IP klien dari header proxy (Vercel/NGINX). `null` bila tidak ada. */
export function clientIp(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || request.headers.get("x-real-ip")?.trim() || null;
}

/** Tolak dengan 429 bila akun atau IP sudah terlalu sering gagal login. */
export async function assertLoginAllowed(input: ThrottleKeys) {
  const keys = keysFor(input);
  const since = new Date(Date.now() - WINDOW_MS);
  const lookup = [keys.id, ...(keys.ip ? [keys.ip] : [])];

  const rows = await db
    .select({ key: loginAttempts.key, total: count() })
    .from(loginAttempts)
    .where(and(inArray(loginAttempts.key, lookup), gt(loginAttempts.attemptedAt, since)))
    .groupBy(loginAttempts.key);

  const totals = new Map(rows.map((row) => [row.key, row.total]));
  const idBlocked = (totals.get(keys.id) ?? 0) >= MAX_PER_IDENTIFIER;
  const ipBlocked = keys.ip ? (totals.get(keys.ip) ?? 0) >= MAX_PER_IP : false;

  if (idBlocked || ipBlocked) {
    throw new ServiceError(
      "Terlalu banyak percobaan login yang gagal. Coba lagi dalam 15 menit.",
      429,
    );
  }
}

/** Catat satu login gagal untuk akun dan IP, lalu bersihkan catatan lama. */
export async function recordLoginFailure(input: ThrottleKeys) {
  const keys = keysFor(input);
  await db
    .insert(loginAttempts)
    .values([{ key: keys.id }, ...(keys.ip ? [{ key: keys.ip }] : [])]);
  await db
    .delete(loginAttempts)
    .where(lt(loginAttempts.attemptedAt, new Date(Date.now() - RETENTION_MS)));
}

/** Login berhasil: hapus hitungan gagal untuk akun ini (hitungan IP tetap). */
export async function clearLoginFailures(input: ThrottleKeys) {
  await db.delete(loginAttempts).where(eq(loginAttempts.key, keysFor(input).id));
}
