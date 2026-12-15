"use client";

import { QtyStepper } from "@/components/product-qty-editor";
import { Field, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/format";
import { outletUnit, rawMaterialCategoryLabel } from "@/lib/inventory";
import type { OutletMaterial } from "@/queries/outlet-requests";

export type OutletRequestProduct = { id: string; name: string };

/** Jumlah per id dagangan (pcs) atau barang pendukung (satuan kirim). */
export type OutletRequestValue = { qty: Record<string, number>; note: string };

export const EMPTY_OUTLET_REQUEST: OutletRequestValue = { qty: {}, note: "" };

/** Isian form menjadi payload API; barang pendukung dalam satuan hitung. */
export function toOutletRequestInput(
  value: OutletRequestValue,
  products: OutletRequestProduct[],
  materials: OutletMaterial[],
) {
  const qtyOf = (id: string) => value.qty[id] ?? 0;
  return {
    products: products
      .filter((product) => qtyOf(product.id) > 0)
      .map((product) => ({
        productId: product.id,
        requestedQty: qtyOf(product.id),
      })),
    materials: materials
      .filter((material) => qtyOf(material.id) > 0)
      .map((material) => ({
        rawMaterialId: material.id,
        requestedQty: qtyOf(material.id) * outletUnit(material).factor,
      })),
    note: value.note.trim() || undefined,
  };
}

/** Daftar barang gerobak dengan tombol tambah/kurang, dikelompokkan. */
export function OutletRequestFields({
  products,
  materials,
  value,
  onChange,
}: {
  products: OutletRequestProduct[];
  materials: OutletMaterial[];
  value: OutletRequestValue;
  onChange: (value: OutletRequestValue) => void;
}) {
  const groups: {
    label: string;
    items: { id: string; name: string; unit: string }[];
  }[] = [];
  if (products.length > 0) {
    groups.push({
      label: "Dagangan",
      items: products.map((product) => ({ ...product, unit: "pcs" })),
    });
  }
  for (const material of materials) {
    const label = rawMaterialCategoryLabel(material.category);
    const item = {
      id: material.id,
      name: material.name,
      unit: outletUnit(material).label,
    };
    const group = groups.find((entry) => entry.label === label);
    if (group) group.items.push(item);
    else groups.push({ label, items: [item] });
  }

  return (
    <div className="space-y-3.5">
      {groups.map((group) => (
        <section key={group.label}>
          <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
            {group.label}
          </h3>
          <ul className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-white">
            {group.items.map((item) => {
              const qty = value.qty[item.id] ?? 0;
              return (
                <li
                  key={item.id}
                  className={cn(
                    "flex items-center gap-3 px-3 py-2",
                    qty > 0 && "bg-brand-soft/50",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold break-words text-ink">
                      {item.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{item.unit}</p>
                  </div>
                  <div className="w-32 shrink-0">
                    <QtyStepper
                      value={qty}
                      label={`${item.name} (${item.unit})`}
                      onChange={(next) =>
                        onChange({
                          ...value,
                          qty: { ...value.qty, [item.id]: next },
                        })
                      }
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Belum ada barang yang bisa diminta. Hubungi admin.
        </p>
      ) : null}
      <Field label="Catatan untuk gudang" htmlFor="outlet-note" optional>
        <Textarea
          id="outlet-note"
          value={value.note}
          onChange={(event) => onChange({ ...value, note: event.target.value })}
          maxLength={300}
          placeholder="mis. Besok ada acara, kemungkinan ramai"
          className="min-h-[64px]"
        />
      </Field>
    </div>
  );
}
