/**
 * Kas berjalan di layar kasir. Terpisah dari `shift-cash.ts` karena berkas itu
 * memakai `node:crypto` dan tidak bisa dimuat di HP. Pengeluaran yang ditolak
 * atau dibatalkan tidak mengurangi kas.
 */
export function runningCash(
  openingCash: number,
  totalCashSales: number,
  expenses: { status: string; amount: number }[],
) {
  return expenses.reduce(
    (cash, expense) =>
      expense.status === "REJECTED" || expense.status === "CANCELLED"
        ? cash
        : cash - expense.amount,
    openingCash + totalCashSales,
  );
}
