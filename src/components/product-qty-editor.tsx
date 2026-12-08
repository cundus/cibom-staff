"use client";

import { useMemo, useState } from "react";
import { Minus, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { cn, formatDate, formatNumber, formatRupiah } from "@/lib/format";

export type AllocationProductOption = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
};

export function QtyStepper({
  value,
  onChange,
  label,
  min = 0,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
}) {
  return (
    <div className="flex h-11 items-center justify-between rounded-lg border border-line bg-white px-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className="grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        aria-label={`Kurangi ${label}`}
      >
        <Minus className="size-4" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, 6);
          onChange(digits ? Math.max(min, Number(digits)) : min);
        }}
        className="w-12 bg-transparent text-center text-base font-bold text-ink outline-none"
        aria-label={`Jumlah ${label}`}
      />
      <button
        type="button"
        onClick={() => onChange(Math.min(100_000, value + 1))}
        className="grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
        aria-label={`Tambah ${label}`}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

/**
 * Daftar produk dengan stepper qty untuk alokasi stok & kirim restock (H04/H05).
 * Dipakai bersama oleh halaman alokasi stok dan Live Shift Berjalan (H09).
 */
export function ProductQtyEditor({
  products,
  qty,
  onQtyChange,
  kitchenStock,
  emptyMessage = "Produk tidak ditemukan",
}: {
  products: AllocationProductOption[];
  qty: Record<string, number>;
  onQtyChange: (productId: string, value: number) => void;
  /** Stok dapur per produk; bila diisi, tampilkan info FIFO non-blocking. */
  kitchenStock?: Record<
    string,
    { qtyRemaining: number; oldestBatchDate: string }
  >;
  emptyMessage?: string;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return products;
    return products.filter(
      (product) =>
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query),
    );
  }, [products, search]);

  const selectedCount = products.filter(
    (product) => (qty[product.id] ?? 0) > 0,
  ).length;

  return (
    <div>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari produk..."
            className="pl-9"
            aria-label="Cari produk restock"
          />
        </div>
        <Badge tone="brand" className="w-fit">
          {selectedCount} produk dipilih
        </Badge>
      </div>

      {filtered.length > 0 ? (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {filtered.map((product) => {
            const value = qty[product.id] ?? 0;
            const kitchenInfo = kitchenStock?.[product.id];
            const kitchenQty = kitchenStock
              ? (kitchenInfo?.qtyRemaining ?? 0)
              : null;
            const overStock = kitchenQty !== null && value > kitchenQty;
            return (
              <div
                key={product.id}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
                  value > 0
                    ? "border-brand/30 bg-brand-soft/50"
                    : "border-line bg-white",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {product.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {product.category} · {formatRupiah(product.sellPrice)}
                  </p>
                  {kitchenQty !== null ? (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span
                        title={
                          kitchenInfo
                            ? `Batch tertua: ${formatDate(kitchenInfo.oldestBatchDate)}`
                            : undefined
                        }
                      >
                        <Badge
                          tone={kitchenQty > 0 ? "success" : "neutral"}
                          className="px-2 py-0.5 text-[11px]"
                        >
                          Stok dapur: {formatNumber(kitchenQty)} pcs
                        </Badge>
                      </span>
                      {overStock ? (
                        <span className="text-[11px] font-semibold text-[#8a6107]">
                          Melebihi stok tercatat
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  {overStock ? (
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      Tetap bisa disimpan; stok dapur yang ada dipotong FIFO dan
                      selisihnya dicatat sebagai peringatan.
                    </p>
                  ) : null}
                </div>
                <div className="w-32 shrink-0">
                  <QtyStepper
                    value={value}
                    onChange={(next) => onQtyChange(product.id, next)}
                    label={product.name}
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-line bg-[#fffaf3] px-4 py-6 text-center">
          <p className="text-sm font-semibold text-ink">{emptyMessage}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Coba kata kunci lain.
          </p>
        </div>
      )}
    </div>
  );
}
