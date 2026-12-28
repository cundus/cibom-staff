"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { QtyStepper } from "@/components/product-qty-editor";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { cn } from "@/lib/format";
import { outletUnit, rawMaterialCategoryLabel } from "@/lib/inventory";
import type { OutletMaterial } from "@/queries/outlet-requests";

/**
 * Editor qty barang pendukung untuk restock tengah shift. Nilai `qty` dalam
 * satuan kirim (mis. per 100 gram atau per pak), sama seperti form permintaan
 * gerobak; kalikan dengan `outletUnit(material).factor` saat mengirim API.
 */
export function MaterialQtyEditor({
  materials,
  qty,
  onQtyChange,
  emptyMessage = "Barang pendukung tidak ditemukan",
}: {
  materials: OutletMaterial[];
  qty: Record<string, number>;
  onQtyChange: (rawMaterialId: string, value: number) => void;
  emptyMessage?: string;
}) {
  const [search, setSearch] = useState("");
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return materials;
    return materials.filter(
      (material) =>
        material.name.toLowerCase().includes(query) ||
        rawMaterialCategoryLabel(material.category)
          .toLowerCase()
          .includes(query),
    );
  }, [materials, search]);

  const selectedCount = materials.filter(
    (material) => (qty[material.id] ?? 0) > 0,
  ).length;

  return (
    <div>
      <div className="mb-2 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Cari barang pendukung..."
            className="pl-9"
            aria-label="Cari barang pendukung restock"
          />
        </div>
        <Badge tone="brand" className="w-fit">
          {selectedCount} barang dipilih
        </Badge>
      </div>

      {filtered.length > 0 ? (
        <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
          {filtered.map((material) => {
            const value = qty[material.id] ?? 0;
            const unit = outletUnit(material);
            return (
              <div
                key={material.id}
                className={cn(
                  "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
                  value > 0
                    ? "border-brand/30 bg-brand-soft/50"
                    : "border-line bg-white",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {material.name}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {rawMaterialCategoryLabel(material.category)} · per{" "}
                    {unit.label}
                  </p>
                </div>
                <div className="w-32 shrink-0">
                  <QtyStepper
                    value={value}
                    onChange={(next) => onQtyChange(material.id, next)}
                    label={material.name}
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
