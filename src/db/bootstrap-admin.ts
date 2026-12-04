import "dotenv/config";
import bcrypt from "bcryptjs";
import { eq, inArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { normalizeEmail, normalizePhone } from "../lib/normalize";
import { users } from "./schema";

/**
 * Safe one-time bootstrap for the first production owner.
 *
 * Refuses to run when an owner/developer already exists. Never seeds demo users
 * or data. Credentials are read from environment variables so they are not
 * persisted in Git or written to the database logs.
 */
async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set.");
  }

  const name = process.env.BOOTSTRAP_ADMIN_NAME?.trim();
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME?.trim().toLowerCase();
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const emailInput = process.env.BOOTSTRAP_ADMIN_EMAIL?.trim();
  const phoneInput = process.env.BOOTSTRAP_ADMIN_PHONE?.trim();

  if (!name || !username || !password) {
    throw new Error(
      "Set BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_USERNAME, dan BOOTSTRAP_ADMIN_PASSWORD terlebih dahulu.",
    );
  }

  if (!/^[a-z0-9._]{3,30}$/.test(username)) {
    throw new Error(
      "BOOTSTRAP_ADMIN_USERNAME harus 3-30 karakter dan hanya boleh berisi huruf, angka, titik, atau underscore.",
    );
  }

  if (password.length < 8) {
    throw new Error("BOOTSTRAP_ADMIN_PASSWORD minimal 8 karakter.");
  }

  const email = emailInput ? normalizeEmail(emailInput) : null;
  const phone = phoneInput ? normalizePhone(phoneInput) : null;

  if (emailInput && !email) {
    throw new Error("BOOTSTRAP_ADMIN_EMAIL tidak valid.");
  }

  if (phoneInput && !phone) {
    throw new Error("BOOTSTRAP_ADMIN_PHONE tidak valid.");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);

  try {
    const [ownerCount] = await db
      .select({ count: sql<number>`count(*)`.mapWith(Number) })
      .from(users)
      .where(inArray(users.role, ["OWNER", "DEVELOPER"]));

    if ((ownerCount?.count ?? 0) > 0) {
      throw new Error(
        "Database sudah memiliki akun Owner atau Developer. Bootstrap tidak dijalankan.",
      );
    }

    const conditions = [
      eq(sql`lower(${users.username})`, username),
    ];
    if (email) conditions.push(eq(sql`lower(${users.email})`, email));
    if (phone) conditions.push(eq(users.phone, phone));

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(or(...conditions))
      .limit(1);

    if (existing) {
      throw new Error(
        "Username, email, atau nomor HP sudah dipakai akun lain.",
      );
    }

    const [created] = await db
      .insert(users)
      .values({
        name,
        username,
        email,
        phone,
        passwordHash: await bcrypt.hash(password, 12),
        role: "OWNER",
      })
      .returning({
        id: users.id,
        name: users.name,
        username: users.username,
      });

    console.log("Akun Owner berhasil dibuat.");
    console.log(`Nama     : ${created.name}`);
    console.log(`Username : ${created.username}`);
    console.log(
      "Password : sesuai BOOTSTRAP_ADMIN_PASSWORD yang kamu masukkan (tidak dicetak).",
    );
    console.log("Segera simpan kredensial di tempat aman.");
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error(
    "Bootstrap admin gagal:",
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});
