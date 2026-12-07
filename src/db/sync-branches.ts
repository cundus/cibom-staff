import "dotenv/config";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { branches, businessUnits } from "./schema";

/**
 * Sinkronisasi 21 outlet aktif (M04) mengikuti `docs/ref/cabang.txt`.
 *
 * Idempoten:
 * - Unit usaha `CIMOL` & `JASUKE` dipastikan ada.
 * - Cabang dicocokkan lewat `lower(name)`.
 * - Cabang baru dibuat aktif; cabang lama hanya di-update nama & unit usahanya,
 *   tanpa menghapus cabang lain atau data shift/transaksi.
 */
const OUTLETS: { name: string; unitCode: "CIMOL" | "JASUKE" }[] = [
  { name: "Mekarwangi", unitCode: "CIMOL" },
  { name: "Nopteng 01", unitCode: "CIMOL" },
  { name: "SMP 16", unitCode: "CIMOL" },
  { name: "PSM 04", unitCode: "CIMOL" },
  { name: "Gasmin 20", unitCode: "CIMOL" },
  { name: "Borma 05", unitCode: "CIMOL" },
  { name: "Indrayasa 27", unitCode: "CIMOL" },
  { name: "Bubat 25", unitCode: "CIMOL" },
  { name: "Blok 4 (30)", unitCode: "CIMOL" },
  { name: "Marga 20", unitCode: "CIMOL" },
  { name: "TKI 03", unitCode: "CIMOL" },
  { name: "STT 01", unitCode: "CIMOL" },
  { name: "Sulaksana 29", unitCode: "CIMOL" },
  { name: "Cangkuang 14", unitCode: "CIMOL" },
  { name: "SMA Day 11", unitCode: "CIMOL" },
  { name: "Mengger 01", unitCode: "CIMOL" },
  { name: "Baci 25", unitCode: "CIMOL" },
  { name: "Desa RC 01", unitCode: "CIMOL" },
  { name: "Verbas Jasuke", unitCode: "JASUKE" },
  { name: "RCM Jasuke", unitCode: "JASUKE" },
  { name: "Borma Jasuke", unitCode: "JASUKE" },
];

const UNITS = [
  { code: "CIMOL", name: "Cimol", sortOrder: 0 },
  { code: "JASUKE", name: "Jasuke", sortOrder: 1 },
];

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set.");
  }

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);

  console.log("Menyinkronkan unit usaha & cabang awal...");

  await db.insert(businessUnits).values(UNITS).onConflictDoNothing();

  const unitRows = await db
    .select({
      id: businessUnits.id,
      code: businessUnits.code,
    })
    .from(businessUnits);

  const unitByCode = new Map(unitRows.map((unit) => [unit.code.toUpperCase(), unit]));
  for (const unit of UNITS) {
    if (!unitByCode.has(unit.code)) {
      throw new Error(`Unit usaha ${unit.code} gagal dibuat.`);
    }
  }

  let created = 0;
  let updated = 0;
  let unchanged = 0;

  for (const outlet of OUTLETS) {
    const businessUnit = unitByCode.get(outlet.unitCode)!;
    const [existing] = await db
      .select({
        id: branches.id,
        name: branches.name,
        businessUnitId: branches.businessUnitId,
      })
      .from(branches)
      .where(eq(sql<string>`lower(${branches.name})`, outlet.name.toLowerCase()))
      .limit(1);

    if (!existing) {
      await db.insert(branches).values({
        name: outlet.name,
        businessUnitId: businessUnit.id,
        isActive: true,
      });
      created += 1;
      console.log(`+ dibuat   : ${outlet.name} (${outlet.unitCode})`);
      continue;
    }

    if (
      existing.name === outlet.name &&
      existing.businessUnitId === businessUnit.id
    ) {
      unchanged += 1;
      console.log(`= sesuai   : ${outlet.name} (${outlet.unitCode})`);
      continue;
    }

    await db
      .update(branches)
      .set({
        name: outlet.name,
        businessUnitId: businessUnit.id,
        updatedAt: new Date(),
      })
      .where(eq(branches.id, existing.id));
    updated += 1;
    console.log(`~ diperbarui: ${outlet.name} (${outlet.unitCode})`);
  }

  await pool.end();

  console.log("");
  console.log(`Selesai. Total ${OUTLETS.length} outlet.`);
  console.log(`Dibuat    : ${created}`);
  console.log(`Diperbarui: ${updated}`);
  console.log(`Sesuai    : ${unchanged}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
