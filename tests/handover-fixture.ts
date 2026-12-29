import type { Pool } from "pg";

/**
 * Catatan serah terima yang ditulis staff sendiri dan belum disetujui, siap
 * dipakai membuka shift lewat `handoverId`.
 */
export async function seedHandover(
  pool: Pool,
  input: {
    staffId: string;
    branchId: string;
    items: { productId: string; qty: number }[];
  },
): Promise<string> {
  await pool.query(
    "DELETE FROM stock_handovers WHERE recipient_id = $1 AND status = 'PENDING' AND allocation_id IS NULL",
    [input.staffId],
  );
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO stock_handovers
       (handover_date, branch_id, recipient_id, items, written_by_id, written_by_recipient)
     VALUES (to_char(now() at time zone 'Asia/Jakarta', 'YYYY-MM-DD'), $1, $2::uuid, $3::jsonb, $2::uuid, true)
     RETURNING id`,
    [
      input.branchId,
      input.staffId,
      JSON.stringify(
        input.items.map((item) => ({ ...item, productName: "Produk tes" })),
      ),
    ],
  );
  return rows[0].id;
}

/** Hapus serah terima dan paketnya sebelum cabang/staff tes dihapus. */
export async function clearHandovers(pool: Pool, branchIds: string[]) {
  await pool.query(
    "DELETE FROM stock_handovers WHERE branch_id = ANY($1::uuid[])",
    [branchIds],
  );
  await pool.query(
    "DELETE FROM stock_allocations WHERE branch_id = ANY($1::uuid[])",
    [branchIds],
  );
}

/**
 * Paket cara lama tanpa serah terima (dulu dibuat admin di Alokasi stok). Paket
 * seperti ini masih bisa ada di database, jadi harus tetap bisa dipakai.
 */
export async function seedPackage(
  actorId: string,
  input: {
    branchId?: string;
    staffId?: string;
    items: { productId: string; allocatedQty: number }[];
  },
) {
  const [{ db }, { createStockAllocationTx }] = await Promise.all([
    import("../src/db"),
    import("../src/services/allocations"),
  ]);
  return db.transaction((tx) => createStockAllocationTx(tx, input, actorId));
}
