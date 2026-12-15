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

const globalForDb = globalThis as unknown as {
  cibomPool: Pool | undefined;
};

const pool =
  globalForDb.cibomPool ??
  new Pool({
    connectionString: poolUrl.href,
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 15_000,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.cibomPool = pool;
}

export const db = drizzle(pool, { schema });
export { pool };

/** `db` itu sendiri atau `tx` di dalam `db.transaction(...)`. */
export type DbExecutor =
  | typeof db
  | Parameters<Parameters<typeof db.transaction>[0]>[0];
