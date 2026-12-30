import { createHash } from "node:crypto";

export function calculateExpectedCash(
  openingCash: number,
  totalCashSales: number,
  totalExpenses: number,
) {
  return openingCash + totalCashSales - totalExpenses;
}

/**
 * Penanda isi shift saat layar tutup shift dibuka. Bila berbeda saat dikirim,
 * ada catatan baru (mis. teman satu shift masih jualan) sehingga uang dan
 * barang perlu dicek ulang.
 */
export function shiftActivityKey(
  totals: {
    totalTransactions: number;
    totalCashSales: number;
    totalQrisSales: number;
    totalExpenses: number;
  },
  stock: { restockedQty: number; soldQty: number }[],
) {
  const content = [
    totals.totalTransactions,
    totals.totalCashSales,
    totals.totalQrisSales,
    totals.totalExpenses,
    stock.reduce((sum, item) => sum + item.restockedQty, 0),
    stock.reduce((sum, item) => sum + item.soldQty, 0),
  ].join("-");
  // Diacak karena ikut terkirim ke layar tutup shift, yang tidak menampilkan angka kas.
  return createHash("sha256").update(content).digest("hex");
}
