export function calculateExpectedCash(
  openingCash: number,
  totalCashSales: number,
  totalExpenses: number,
) {
  return openingCash + totalCashSales - totalExpenses;
}
