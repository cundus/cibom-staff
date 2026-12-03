import "dotenv/config";
import { sql } from "drizzle-orm";
import { readMigrationFiles } from "drizzle-orm/migrator";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);

  console.log("Running migrations...");
  const migrations = readMigrationFiles({ migrationsFolder: "./drizzle" });

  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS "drizzle"`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS "drizzle"."__drizzle_migrations" (
      id SERIAL PRIMARY KEY,
      hash text NOT NULL,
      created_at bigint
    )
  `);

  const { rows } = await pool.query<{ created_at: string }>(
    `SELECT created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at DESC LIMIT 1`,
  );
  const lastCreatedAt = rows[0] ? Number(rows[0].created_at) : -1;

  // Jalankan tiap migrasi dalam transaksinya sendiri agar nilai enum baru
  // (ALTER TYPE ... ADD VALUE) ter-commit sebelum dipakai constraint migrasi berikutnya.
  let applied = 0;
  for (const migration of migrations) {
    if (lastCreatedAt >= migration.folderMillis) continue;
    await db.transaction(async (tx) => {
      for (const stmt of migration.sql) {
        await tx.execute(sql.raw(stmt));
      }
      await tx.execute(
        sql`INSERT INTO "drizzle"."__drizzle_migrations" ("hash", "created_at") VALUES (${migration.hash}, ${migration.folderMillis})`,
      );
    });
    applied += 1;
  }

  await pool.end();
  console.log(`Migrations complete (${applied} applied).`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
