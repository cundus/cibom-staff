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

/** Pelanggaran unique constraint PostgreSQL (kode 23505). */
export function isUniqueViolation(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "23505"
  );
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
