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

/**
 * Pembatas dilewati hanya di `next dev`. `next build`/`next start` dan Vercel
 * selalu memakai `NODE_ENV=production`, jadi pembatas tetap aktif di sana.
 */
function isThrottleDisabled() {
  return process.env.NODE_ENV === "development";
}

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
  if (isThrottleDisabled()) return;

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

/** Batas pendaftaran publik per IP dalam satu jendela waktu. */
const MAX_REGISTRATIONS_PER_IP = 10;

/** Lebih longgar: banyak karyawan bisa mengisi dari satu WiFi yang sama. */
const MAX_EMPLOYEE_FORMS_PER_IP = 40;

function registrationKey(ip: string) {
  return `reg-ip:${ip}`;
}

function employeeFormKey(ip: string) {
  return `emp-ip:${ip}`;
}

/**
 * Tolak pendaftaran publik dengan 429 bila IP yang sama sudah terlalu sering
 * mengirim form. `ip` null (mis. di lingkungan lokal tanpa header proxy)
 * dilewati agar pendaftaran tetap bisa diuji.
 */
export async function assertRegistrationAllowed(ip: string | null) {
  if (!ip) return;
  await assertPublicFormAllowed(registrationKey(ip), MAX_REGISTRATIONS_PER_IP);
}

/** Batas form data karyawan (`/data-karyawan`) per IP. */
export async function assertEmployeeFormAllowed(ip: string | null) {
  if (!ip) return;
  await assertPublicFormAllowed(employeeFormKey(ip), MAX_EMPLOYEE_FORMS_PER_IP);
}

async function assertPublicFormAllowed(key: string, max: number) {
  if (isThrottleDisabled()) return;

  const [row] = await db
    .select({ total: count() })
    .from(loginAttempts)
    .where(
      and(
        eq(loginAttempts.key, key),
        gt(loginAttempts.attemptedAt, new Date(Date.now() - WINDOW_MS)),
      ),
    );
  if ((row?.total ?? 0) >= max) {
    throw new ServiceError(
      "Terlalu banyak pendaftaran dari jaringan ini. Coba lagi dalam 15 menit.",
      429,
    );
  }
}

/** Catat satu pendaftaran publik per IP, lalu bersihkan catatan lama. */
export async function recordRegistrationAttempt(ip: string | null) {
  if (ip) await recordPublicForm(registrationKey(ip));
}

/** Catat satu pengiriman form data karyawan per IP. */
export async function recordEmployeeFormAttempt(ip: string | null) {
  if (ip) await recordPublicForm(employeeFormKey(ip));
}

async function recordPublicForm(key: string) {
  await db.insert(loginAttempts).values({ key });
  await db
    .delete(loginAttempts)
    .where(lt(loginAttempts.attemptedAt, new Date(Date.now() - RETENTION_MS)));
}

