// Butuh PostgreSQL lokal; otomatis skip bila tidak tersedia.
// node --env-file=.env --import tsx --test tests/kitchen-fifo.test.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { inArray } from "drizzle-orm";

const databaseUrl = process.env.DATABASE_URL;
const isLocal =
  databaseUrl &&
  ["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname);

test("potong stok dapur beberapa produk sekaligus tetap FIFO", async (t) => {
  if (!isLocal) {
    t.skip("Hanya berjalan di database lokal");
    return;
  }
  const { db } = await import("../src/db");
  const { productionBatches, products } = await import("../src/db/schema");
  const { deductKitchenStockFifo } = await import(
    "../src/services/production-batches"
  );
  try {
    await db.select().from(productionBatches).limit(1);
  } catch {
    t.skip("Database lokal belum dimigrasi");
    return;
  }

  const [risol, sosis, kosong] = [randomUUID(), randomUUID(), randomUUID()];
  const [tua, muda, batal, sosisA] = Array.from({ length: 4 }, () =>
    randomUUID(),
  );
  const undo = new Error("rollback");

  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.insert(products).values(
        [risol, sosis, kosong].map((id) => ({
          id,
          name: `FIFO QA ${id}`,
          sellPrice: 1_000,
        })),
      );
      const batch = (
        id: string,
        productId: string,
        day: string,
        qty: number,
        status: "ACTIVE" | "VOID" = "ACTIVE",
      ) => ({
        id,
        productId,
        batchCode: `FIFO-${id}`,
        productionDate: new Date(`${day}T05:00:00Z`),
        qtyProduced: qty,
        qtyRemaining: qty,
        status,
        ...(status === "VOID"
          ? { voidedAt: new Date(), voidReason: "Batch salah catat" }
          : {}),
      });
      await tx
        .insert(productionBatches)
        .values([
          batch(muda, risol, "2026-01-03", 10),
          batch(sosisA, sosis, "2026-01-02", 4),
          batch(tua, risol, "2026-01-01", 5),
          batch(batal, risol, "2025-12-01", 9, "VOID"),
        ]);

      const plans = await deductKitchenStockFifo(tx, [
        { productId: sosis, qty: 6 },
        { productId: risol, qty: 7 },
        { productId: kosong, qty: 3 },
        { productId: risol, qty: 0 },
      ]);
      // Urut sesuai permintaan; batch tertua dulu; kurang stok tidak diblokir.
      assert.deepEqual(plans, [
        {
          deductions: [{ batchId: sosisA, qty: 4 }],
          primaryBatchId: sosisA,
          totalDeducted: 4,
          shortfall: 2,
        },
        {
          deductions: [
            { batchId: tua, qty: 5 },
            { batchId: muda, qty: 2 },
          ],
          primaryBatchId: tua,
          totalDeducted: 7,
          shortfall: 0,
        },
        { deductions: [], primaryBatchId: null, totalDeducted: 0, shortfall: 3 },
        { deductions: [], primaryBatchId: null, totalDeducted: 0, shortfall: 0 },
      ]);

      const rows = await tx
        .select({
          id: productionBatches.id,
          qty: productionBatches.qtyRemaining,
        })
        .from(productionBatches)
        .where(inArray(productionBatches.id, [tua, muda, batal, sosisA]));
      assert.deepEqual(Object.fromEntries(rows.map((row) => [row.id, row.qty])), {
        [tua]: 0,
        [muda]: 8,
        [batal]: 9,
        [sosisA]: 0,
      });
      throw undo;
    }),
    (error) => {
      if (error !== undo) throw error;
      return true;
    },
  );
});
