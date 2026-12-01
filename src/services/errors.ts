/**
 * Error bisnis yang aman ditampilkan ke user. Route handler mengubahnya jadi
 * respons JSON `{ error, fields }` dengan status yang sama (lihat
 * `handleRouteError` di `@/lib/api`).
 */
export class ServiceError extends Error {
  status: number;
  fields?: Record<string, string>;

  constructor(message: string, status = 400, fields?: Record<string, string>) {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.fields = fields;
  }
}

type PgErrorFields = { code: string; constraint?: string };

/**
 * Ambil error asli PostgreSQL. Drizzle membungkus error driver di
 * `DrizzleQueryError` dengan error `pg` di `cause`, jadi rantai `cause`
 * ditelusuri beberapa tingkat.
 */
export function pgErrorOf(error: unknown): PgErrorFields | null {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (typeof current !== "object") return null;
    const candidate = current as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === "string") {
      return {
        code: candidate.code,
        constraint:
          typeof candidate.constraint === "string" ? candidate.constraint : undefined,
      };
    }
    current = candidate.cause;
  }
  return null;
}

/**
 * Pelanggaran unique constraint PostgreSQL (kode 23505). Bila `constraint`
 * diisi, hanya cocok untuk constraint/index dengan nama tersebut.
 */
export function isUniqueViolation(error: unknown, constraint?: string) {
  const pgError = pgErrorOf(error);
  if (pgError?.code !== "23505") return false;
  return constraint === undefined || pgError.constraint === constraint;
}

/** Jalankan `fn`; bila kena unique violation, lempar `ServiceError` 409 sebagai gantinya. */
export async function onUniqueViolation<T>(
  fn: () => Promise<T>,
  toError: () => ServiceError,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isUniqueViolation(error)) throw toError();
    throw error;
  }
}
