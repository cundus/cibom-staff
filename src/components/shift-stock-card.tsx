"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { useLiveRefresh } from "@/components/use-live-refresh";

/** Penjualan teman satu shift ikut muncul tanpa membebani server. */
const REFRESH_MS = 60_000;

type StockRow = {
  id: string;
  productName: string;
  restockedQty: number;
  soldQty: number;
  totalStock: number;
  remaining: number;
};

/**
 * Stok barang dagangan shift berjalan di beranda penjual: dibawa, terjual, dan
 * sisa. Dipakai untuk mencocokkan barang di gerobak dengan catatan, supaya
 * penjualan yang belum dicatat ketahuan sebelum tutup shift.
 */
export function ShiftStockCard({
  stock,
  pendingRestockCount,
}: {
  stock: StockRow[];
  pendingRestockCount: number;
}) {
  useLiveRefresh(true, REFRESH_MS);

  const total = stock.reduce(
    (sum, item) => ({
      brought: sum.brought + item.totalStock,
      sold: sum.sold + item.soldQty,
      remaining: sum.remaining + item.remaining,
    }),
    { brought: 0, sold: 0, remaining: 0 },
  );

  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5">
        <div>
          <h2 className="font-display text-base font-bold text-ink">
            Stok di gerobak
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Menurut catatan, dalam porsi
          </p>
        </div>
        <Link
          href="/shift/pos"
          className="flex shrink-0 items-center gap-1 text-xs font-bold text-brand transition hover:text-brand-dark"
        >
          Buka kasir
          <ChevronRight className="size-3.5" />
        </Link>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th scope="col" className="py-2 pl-4 text-left font-medium sm:pl-5">
              Barang
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Dibawa
            </th>
            <th scope="col" className="px-2 py-2 text-right font-medium">
              Terjual
            </th>
            <th scope="col" className="py-2 pr-4 pl-2 text-right font-medium sm:pr-5">
              Sisa
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70 border-y border-line/70 tabular-nums">
          {stock.map((item) => (
            <tr key={item.id}>
              <th scope="row" className="py-2.5 pl-4 text-left font-semibold text-ink sm:pl-5">
                {item.productName}
                {item.restockedQty > 0 ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Termasuk tambahan {item.restockedQty}
                  </span>
                ) : null}
              </th>
              <td className="px-2 py-2.5 text-right text-ink">{item.totalStock}</td>
              <td className="px-2 py-2.5 text-right text-ink">{item.soldQty}</td>
              <td className="py-2.5 pr-4 pl-2 text-right font-bold text-ink sm:pr-5">
                {item.remaining > 0 ? item.remaining : "Habis"}
              </td>
            </tr>
          ))}
        </tbody>
        {stock.length > 1 ? (
          <tfoot className="font-bold text-ink tabular-nums">
            <tr>
              <th scope="row" className="py-2.5 pl-4 text-left sm:pl-5">
                Total
              </th>
              <td className="px-2 py-2.5 text-right">{total.brought}</td>
              <td className="px-2 py-2.5 text-right">{total.sold}</td>
              <td className="py-2.5 pr-4 pl-2 text-right sm:pr-5">{total.remaining}</td>
            </tr>
          </tfoot>
        ) : null}
      </table>

      <div className="space-y-1.5 bg-[#fff7ee] px-4 py-3 text-xs leading-relaxed text-[#6f5b4c] sm:px-5">
        <p>
          <b className="text-ink">Cocokkan dengan barang di gerobak.</b> Kalau
          barang aslinya lebih sedikit dari Sisa, mungkin ada penjualan yang
          belum dicatat.
        </p>
        {pendingRestockCount > 0 ? (
          <p>
            Ada {pendingRestockCount} kiriman tambahan yang belum diterima di
            kasir, jadi belum masuk hitungan ini.
          </p>
        ) : null}
      </div>
    </section>
  );
}
