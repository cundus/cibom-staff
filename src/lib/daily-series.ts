import { jakartaDateKey } from "./format";

export type DailyPoint = {
  date: string;
  total: number;
  count: number;
  cash: number;
  qris: number;
};

/** Lengkapi deret harian agar hari tanpa transaksi tetap muncul dengan nilai 0. */
export function fillDailySeries(
  fromKey: string,
  toKey: string,
  rows: (Pick<DailyPoint, "date" | "total" | "count"> & Partial<DailyPoint>)[],
) {
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const result: DailyPoint[] = [];
  let cursor = new Date(`${fromKey}T12:00:00+07:00`).getTime();
  const end = new Date(`${toKey}T12:00:00+07:00`).getTime();
  let guard = 0;

  while (cursor <= end && guard < 100) {
    const key = jakartaDateKey(new Date(cursor));
    const row = byDate.get(key);
    result.push({
      date: key,
      total: row?.total ?? 0,
      count: row?.count ?? 0,
      cash: row?.cash ?? 0,
      qris: row?.qris ?? 0,
    });
    cursor += 86_400_000;
    guard++;
  }
  return result;
}
