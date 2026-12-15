"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { cn, formatRupiah } from "@/lib/format";
import {
  isWeighedOnPurchase,
  purchaseUnitPrice,
  rawMaterialCategoryLabel,
} from "@/lib/inventory";
import type { LastPurchase } from "@/queries/raw-material-purchases";
import type { RawMaterialOption } from "@/queries/raw-materials";

const RECENT_LIMIT = 8;

/** Mis. `Rp 35.000 / kg`. */
export function priceLabelOf(
  material: RawMaterialOption,
  purchase: Pick<LastPurchase, "totalCost" | "usageQty">,
) {
  const { price, unit } = purchaseUnitPrice(material, purchase);
  return `${formatRupiah(price)} / ${unit}`;
}

type MaterialPickerProps = {
  open: boolean;
  onClose: () => void;
  onPick: (rawMaterialId: string) => void;
  materials: RawMaterialOption[];
  lastByMaterial: Map<string, LastPurchase>;
  /** Barang yang sudah ada di nota ini; tidak bisa dipilih dua kali. */
  usedIds: string[];
};

/** Pemilih barang ramah HP: cari nama, atau ketuk dari yang baru dibeli. */
export function MaterialPicker({
  open,
  onClose,
  ...listProps
}: MaterialPickerProps) {
  return (
    <Modal open={open} onClose={onClose} title="Pilih barang">
      <PickerList {...listProps} />
    </Modal>
  );
}

/** Dipasang hanya saat terbuka, sehingga kata cari selalu mulai kosong. */
function PickerList({
  onPick,
  materials,
  lastByMaterial,
  usedIds,
}: Omit<MaterialPickerProps, "open" | "onClose">) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);

  const groups: { label: string; items: RawMaterialOption[] }[] = [];
  if (words.length > 0) {
    const found = materials.filter((material) => {
      const name = material.name.toLowerCase();
      return words.every((word) => name.includes(word));
    });
    if (found.length > 0) groups.push({ label: "Hasil pencarian", items: found });
  } else {
    const recent = materials
      .filter((material) => lastByMaterial.has(material.id))
      .sort((a, b) =>
        lastByMaterial
          .get(b.id)!
          .purchaseDate.localeCompare(lastByMaterial.get(a.id)!.purchaseDate),
      )
      .slice(0, RECENT_LIMIT);
    if (recent.length > 0) groups.push({ label: "Baru dibeli", items: recent });

    const recentIds = new Set(recent.map((material) => material.id));
    for (const material of materials) {
      if (recentIds.has(material.id)) continue;
      const label = rawMaterialCategoryLabel(material.category);
      const group = groups.find((entry) => entry.label === label);
      if (group) group.items.push(material);
      else groups.push({ label, items: [material] });
    }
  }

  return (
    <div className="flex h-[62dvh] flex-col gap-3">
      <div className="relative shrink-0">
        <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Cari nama barang..."
          aria-label="Cari nama barang"
          autoComplete="off"
          className="pl-10"
        />
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain">
        {groups.map((group) => (
          <section key={group.label}>
            <h3 className="mb-1 text-xs font-semibold text-muted-foreground">
              {group.label}
            </h3>
            <ul className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-white">
              {group.items.map((material) => {
                const used = usedIds.includes(material.id);
                const last = lastByMaterial.get(material.id);
                return (
                  <li key={material.id}>
                    <button
                      type="button"
                      disabled={used}
                      onClick={() => onPick(material.id)}
                      className={cn(
                        "flex min-h-13 w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition",
                        used ? "opacity-50" : "hover:bg-[#fffaf3]",
                      )}
                    >
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold break-words text-ink">
                          {material.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {isWeighedOnPurchase(material)
                            ? "Ditimbang, isi dalam gram"
                            : `Beli per ${material.purchaseUnit}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground">
                        {used
                          ? "Sudah di nota"
                          : last
                            ? priceLabelOf(material, last)
                            : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {groups.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            Barang tidak ditemukan.
          </p>
        ) : null}
        <p className="pb-1 text-xs leading-relaxed text-muted-foreground">
          Tidak menemukan barangnya? Barang yang satuan atau isinya belum
          lengkap di Data barang belum bisa dibelanjakan.
        </p>
      </div>
    </div>
  );
}
