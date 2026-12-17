import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

/**
 * Aplikasi memakai jalur pooled (PgBouncer) Prisma Postgres. Jalur langsung
 * hanya menerima sekitar 45 sambungan dan penuh saat banyak fungsi Vercel
 * aktif. Migrasi dan skrip tetap memakai jalur langsung dari DATABASE_URL.
 */
const poolUrl = new URL(connectionString);
if (poolUrl.hostname === "db.prisma.io") {
  poolUrl.hostname = "pooled.db.prisma.io";
}

function parsePositiveInt(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

const isPrismaPooled = poolUrl.hostname === "pooled.db.prisma.io";
const defaultMax = isPrismaPooled ? 5 : 15;
const defaultIdleTimeoutMillis = isPrismaPooled ? 5_000 : 30_000;
const max = parsePositiveInt(process.env.DB_POOL_MAX) ?? defaultMax;
const idleTimeoutMillis =
  parsePositiveInt(process.env.DB_POOL_IDLE_TIMEOUT_MS) ??
  defaultIdleTimeoutMillis;

const globalForDb = globalThis as unknown as {
  cibomPool: Pool | undefined;
};

const pool =
  globalForDb.cibomPool ??
  new Pool({
    connectionString: poolUrl.href,
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis: 15_000,
  });

globalForDb.cibomPool = pool;

export const db = drizzle(pool, { schema });
export { pool };

/** `db` itu sendiri atau `tx` di dalam `db.transaction(...)`. */
export type DbExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];
