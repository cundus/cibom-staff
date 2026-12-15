"use client";

import { useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { cn } from "@/lib/format";
import { isWeighedOnPurchase, rawMaterialCategoryLabel } from "@/lib/inventory";

export type PickableMaterial = {
  id: string;
  name: string;
  category: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
};

type MaterialPickerProps<T extends PickableMaterial> = {
  open: boolean;
  onClose: () => void;
  onPick: (rawMaterialId: string) => void;
  materials: T[];
  /** Barang yang sudah ada di daftar; tidak bisa dipilih dua kali. */
  usedIds: string[];
  usedLabel: string;
  /** Barang yang ditampilkan paling atas sebelum ada kata cari. */
  pinned?: { label: string; ids: string[] };
  /** Keterangan di bawah nama dan di sisi kanan tiap barang. */
  detail?: (material: T) => ReactNode;
  aside?: (material: T) => ReactNode;
};

/** Pemilih barang ramah HP: cari nama, atau ketuk dari daftar per kategori. */
export function MaterialPicker<T extends PickableMaterial>({
  open,
  onClose,
  ...listProps
}: MaterialPickerProps<T>) {
  return (
    <Modal open={open} onClose={onClose} title="Pilih barang">
      <PickerList {...listProps} />
    </Modal>
  );
}

function purchaseDetail(material: PickableMaterial) {
  return isWeighedOnPurchase(material)
    ? "Ditimbang, isi dalam gram"
    : `Beli per ${material.purchaseUnit}`;
}

/** Dipasang hanya saat terbuka, sehingga kata cari selalu mulai kosong. */
function PickerList<T extends PickableMaterial>({
  onPick,
  materials,
  usedIds,
  usedLabel,
  pinned,
  detail = purchaseDetail,
  aside,
}: Omit<MaterialPickerProps<T>, "open" | "onClose">) {
  const [search, setSearch] = useState("");
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);

  const groups: { label: string; items: T[] }[] = [];
  if (words.length > 0) {
    const found = materials.filter((material) => {
      const name = material.name.toLowerCase();
      return words.every((word) => name.includes(word));
    });
    if (found.length > 0) groups.push({ label: "Hasil pencarian", items: found });
  } else {
    const pinnedItems = (pinned?.ids ?? []).flatMap(
      (id) => materials.find((material) => material.id === id) ?? [],
    );
    if (pinned && pinnedItems.length > 0) {
      groups.push({ label: pinned.label, items: pinnedItems });
    }
    for (const material of materials) {
      if (pinnedItems.includes(material)) continue;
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
                          {detail(material)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-xs text-muted-foreground">
                        {used ? usedLabel : aside?.(material)}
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
          lengkap di Data barang belum bisa dipilih.
        </p>
      </div>
    </div>
  );
}
