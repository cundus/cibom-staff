"use client";

import { useMemo, useState } from "react";
import {
  Building2,
  Calculator,
  ChevronDown,
  CircleAlert,
  CirclePlus,
  ClipboardList,
  Coins,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import { cn, formatNumber, formatRupiah } from "@/lib/format";
import {
  computeRecipeCostSummary,
  formatUnitCostCents,
  type RecipeCostSummary,
} from "@/lib/inventory";
import type { BusinessUnitOption } from "@/queries/business-units";
import type { RawMaterialOption } from "@/queries/raw-materials";
import type {
  ProductWithRecipeRow,
  RecipeMaterialRow,
  RecipeRow,
} from "@/queries/recipes";

type RecipeItemForm = {
  key: string;
  rawMaterialId: string;
  qtyRequired: string;
};

type SavedRecipeItem = {
  rawMaterialId: string;
  rawMaterialName: string;
  usageUnit: string;
  qtyRequired: number;
  avgUnitCostCents: number;
  subtotalCostCents: number;
};

type SaveRecipeResponse = {
  recipe: {
    recipeId: string;
    productId: string;
    batchYield: number;
    notes: string | null;
    items: SavedRecipeItem[];
    summary: RecipeCostSummary;
    updatedHpp: number | null;
  };
};

type SyncHppResponse = {
  productId: string;
  hpp: number;
  summary: RecipeCostSummary;
};

function newItem(): RecipeItemForm {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    rawMaterialId: "",
    qtyRequired: "",
  };
}

function computeTotals(rows: ProductWithRecipeRow[]) {
  return {
    activeProductCount: rows.length,
    recipeCount: rows.filter((row) => row.recipe !== null).length,
    hppMismatchCount: rows.filter(
      (row) => row.recipe !== null && row.hppDifference !== 0,
    ).length,
  };
}

export function RecipeManager({
  initialProducts,
  rawMaterials,
  businessUnits,
  canManage,
}: {
  initialProducts: ProductWithRecipeRow[];
  rawMaterials: RawMaterialOption[];
  businessUnits: BusinessUnitOption[];
  canManage: boolean;
}) {
  const [products, setProducts] = useState(initialProducts);
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [onlyMissing, setOnlyMissing] = useState(false);

  const [editing, setEditing] = useState<ProductWithRecipeRow | null>(null);
  const [batchYield, setBatchYield] = useState("1");
  const [notes, setNotes] = useState("");
  const [syncHpp, setSyncHpp] = useState(false);
  const [items, setItems] = useState<RecipeItemForm[]>([newItem()]);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [syncingId, setSyncingId] = useState<string | null>(null);

  const materialById = useMemo(
    () => new Map(rawMaterials.map((material) => [material.id, material])),
    [rawMaterials],
  );
  const totals = useMemo(() => computeTotals(products), [products]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesUnit =
        unitFilter === "ALL" ||
        (unitFilter === "SHARED"
          ? product.businessUnitId === null
          : product.businessUnitId === null ||
            product.businessUnitId === unitFilter);
      const matchesQuery =
        !query || product.name.toLowerCase().includes(query);
      const matchesMissing = !onlyMissing || product.recipe === null;
      return matchesUnit && matchesQuery && matchesMissing;
    });
  }, [products, unitFilter, search, onlyMissing]);

  const previewSummary = useMemo(() => {
    const mapped = items.map((item) => ({
      qtyRequired: Number(item.qtyRequired) || 0,
      avgUnitCostCents:
        materialById.get(item.rawMaterialId)?.avgUnitCostCents ?? 0,
    }));
    return computeRecipeCostSummary(mapped, Number(batchYield) || 1);
  }, [items, materialById, batchYield]);

  function openRecipe(product: ProductWithRecipeRow) {
    setEditing(product);
    setBatchYield(String(product.recipe?.batchYield ?? 1));
    setNotes(product.recipe?.notes ?? "");
    setSyncHpp(false);
    setFields({});
    setFormError(null);
    setItems(
      product.recipe
        ? product.recipe.items.map((item) => ({
            key: `${item.id}-${Math.random().toString(36).slice(2)}`,
            rawMaterialId: item.rawMaterialId,
            qtyRequired: String(item.qtyRequired),
          }))
        : [newItem()],
    );
  }

  function patchItem(key: string, next: Partial<RecipeItemForm>) {
    setItems((current) =>
      current.map((item) =>
        item.key === key ? { ...item, ...next } : item,
      ),
    );
  }

  function addItem() {
    setItems((current) => [...current, newItem()]);
  }

  function removeItem(key: string) {
    setItems((current) =>
      current.length > 1
        ? current.filter((item) => item.key !== key)
        : current,
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing || saving) return;

    setFormError(null);
    setFields({});

    const batchYieldNumber = Number(batchYield);
    if (
      !Number.isInteger(batchYieldNumber) ||
      batchYieldNumber < 1
    ) {
      setFormError("Jumlah hasil batch harus bilangan bulat minimal 1.");
      return;
    }

    const chosen = items.map((item) => item.rawMaterialId).filter(Boolean);
    if (chosen.length !== items.length) {
      setFormError("Pilih bahan untuk setiap baris resep.");
      return;
    }
    if (new Set(chosen).size !== chosen.length) {
      setFormError(
        "Bahan baku yang sama tidak boleh dipilih dua kali dalam resep.",
      );
      return;
    }
    if (
      items.some(
        (item) =>
          !Number.isInteger(Number(item.qtyRequired)) ||
          Number(item.qtyRequired) < 1,
      )
    ) {
      setFormError("Kebutuhan setiap bahan minimal 1 satuan pakai.");
      return;
    }

    setSaving(true);
    const result = await apiRequest<SaveRecipeResponse>("/api/admin/recipes", {
      method: "POST",
      json: {
        productId: editing.id,
        batchYield: batchYieldNumber,
        notes: notes.trim() || undefined,
        syncProductHpp: syncHpp,
        items: items.map((item) => ({
          rawMaterialId: item.rawMaterialId,
          qtyRequired: Number(item.qtyRequired),
        })),
      },
    });
    setSaving(false);

    if (!result.ok) {
      setFormError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = result.data.recipe;
    const recipeItems: RecipeMaterialRow[] = saved.items.map((item) => ({
      id: item.rawMaterialId,
      rawMaterialId: item.rawMaterialId,
      rawMaterialName: item.rawMaterialName,
      usageUnit: item.usageUnit,
      purchaseUnit:
        materialById.get(item.rawMaterialId)?.purchaseUnit ?? "",
      avgUnitCostCents: item.avgUnitCostCents,
      qtyRequired: item.qtyRequired,
      subtotalCostCents: item.subtotalCostCents,
    }));
    const recipe: RecipeRow = {
      id: saved.recipeId,
      batchYield: saved.batchYield,
      notes: saved.notes,
      updatedAt: new Date().toISOString(),
      items: recipeItems,
      summary: saved.summary,
    };
    const nextHpp = saved.updatedHpp ?? editing.hpp;

    setProducts((current) =>
      current.map((product) =>
        product.id === editing.id
          ? {
              ...product,
              hpp: nextHpp,
              recipe,
              estimatedUnitHpp: saved.summary.unitHppRupiah,
              hppDifference: saved.summary.unitHppRupiah - nextHpp,
            }
          : product,
      ),
    );

    toast.success(
      syncHpp
        ? "Resep disimpan dan HPP produk diperbarui."
        : "Resep produk disimpan.",
    );
    setEditing(null);
  }

  async function applyHpp(product: ProductWithRecipeRow) {
    if (syncingId) return;
    setSyncingId(product.id);
    const result = await apiRequest<SyncHppResponse>(
      `/api/admin/recipes/${product.id}/sync-hpp`,
      { method: "POST" },
    );
    setSyncingId(null);

    if (!result.ok) {
      toast.error(result.error);
      return;
    }

    setProducts((current) =>
      current.map((row) =>
        row.id === product.id
          ? {
              ...row,
              hpp: result.data.hpp,
              hppDifference: (row.estimatedUnitHpp ?? 0) - result.data.hpp,
            }
          : row,
      ),
    );
    toast.success("HPP produk diperbarui dari resep.");
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <ClipboardList className="size-3.5" />
            Inventori dapur
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Resep &amp; HPP
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Susun komposisi bahan per batch, lihat estimasi HPP dari harga rata-rata
            bahan terkini, lalu terapkan ke HPP master produk bila sesuai.
          </p>
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
        <StatCard
          label="Produk punya resep"
          value={`${formatNumber(totals.recipeCount)} / ${formatNumber(totals.activeProductCount)}`}
          hint="Produk aktif yang sudah memiliki komposisi bahan."
          icon={<ClipboardList className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="HPP berbeda dari resep"
          value={formatNumber(totals.hppMismatchCount)}
          hint="HPP master belum sama dengan estimasi biaya resep."
          icon={<Calculator className="size-4" />}
          accent="sun"
        />
      </div>

      <section className="card p-3.5 sm:p-4">
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari produk..."
              className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
              aria-label="Cari produk"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              value={unitFilter}
              onChange={(event) => setUnitFilter(event.target.value)}
              className="min-h-10 w-[150px] rounded-lg text-xs"
              aria-label="Filter unit usaha"
            >
              <option value="ALL">Semua unit</option>
              <option value="SHARED">Umum (bersama)</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setOnlyMissing((current) => !current)}
              aria-pressed={onlyMissing}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition",
                onlyMissing
                  ? "border-[#e9c98f] bg-sun-soft text-[#8a6107]"
                  : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
              )}
            >
              <CircleAlert className="size-3.5" />
              Belum ada resep
            </button>
          </div>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-sm font-semibold text-ink">
            {formatNumber(filtered.length)} produk
          </p>
          <p className="text-xs text-muted-foreground">
            Estimasi HPP memakai biaya rata-rata bahan saat ini.
          </p>
        </div>

        {filtered.length > 0 ? (
          <div className="space-y-2.5">
            {filtered.map((product) => {
              const diff = product.hppDifference;
              const mismatch = diff !== null && diff !== 0;
              return (
                <article key={product.id} className="card p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h2 className="text-sm font-semibold text-ink">
                          {product.name}
                        </h2>
                        <Badge
                          tone={product.businessUnitId ? "brand" : "neutral"}
                          className="px-1.5 py-0.5 text-xs"
                        >
                          <Building2 className="size-3" />
                          {product.businessUnitName ?? "Umum / semua usaha"}
                        </Badge>
                        <Badge tone="outline" className="px-1.5 py-0.5 text-xs">
                          {product.category}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {product.recipe ? (
                          <>
                            <span>
                              Yield{" "}
                              <strong className="text-ink">
                                {formatNumber(product.recipe.batchYield)} pcs/batch
                              </strong>
                            </span>
                            <span>
                              <strong className="text-ink">
                                {formatNumber(product.recipe.items.length)}
                              </strong>{" "}
                              bahan
                            </span>
                          </>
                        ) : (
                          <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                            Belum ada resep
                          </Badge>
                        )}
                      </div>
                      {product.recipe?.notes ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {product.recipe.notes}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2 sm:items-end">
                      {product.recipe ? (
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          <div>
                            <p className="text-xs text-muted-foreground">
                              HPP resep
                            </p>
                            <p className="font-display font-bold text-ink">
                              {formatRupiah(product.estimatedUnitHpp)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">
                              HPP master
                            </p>
                            <p
                              className={cn(
                                "font-display font-bold",
                                mismatch ? "text-[#a77505]" : "text-ink",
                              )}
                            >
                              {formatRupiah(product.hpp)}
                            </p>
                          </div>
                          <Badge
                            tone={mismatch ? "warning" : "success"}
                            className="px-2 py-1 text-xs"
                          >
                            {diff === null
                              ? "—"
                              : diff === 0
                                ? "Sama"
                                : diff > 0
                                  ? `Resep +${formatRupiah(diff)}`
                                  : `Resep −${formatRupiah(Math.abs(diff))}`}
                          </Badge>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Atur resep untuk menghitung estimasi HPP.
                        </p>
                      )}

                      {canManage ? (
                        <div className="flex flex-wrap gap-1.5 sm:justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => openRecipe(product)}
                          >
                            <ClipboardList className="size-4" />
                            Atur resep
                          </Button>
                          {product.recipe ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              loading={syncingId === product.id}
                              disabled={
                                syncingId !== null || product.hppDifference === 0
                              }
                              onClick={() => applyHpp(product)}
                            >
                              <Sparkles className="size-4" />
                              Terapkan ke HPP
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {product.recipe ? (
                    <details className="group mt-3 border-t border-line/70 pt-2.5">
                      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-semibold text-brand [&::-webkit-details-marker]:hidden">
                        <ChevronDown className="size-3.5 transition group-open:rotate-180" />
                        Lihat rincian bahan
                      </summary>
                      <div className="mt-2 overflow-x-auto">
                        <table className="w-full min-w-[560px] text-sm">
                          <thead>
                            <tr className="text-left text-xs font-semibold text-muted-foreground">
                              <th className="pb-1.5 pr-3">Bahan</th>
                              <th className="pb-1.5 pr-3">Kebutuhan / batch</th>
                              <th className="pb-1.5 pr-3">Biaya rata-rata</th>
                              <th className="pb-1.5 text-right">Subtotal</th>
                            </tr>
                          </thead>
                          <tbody>
                            {product.recipe.items.map((item) => (
                              <tr key={item.id} className="border-t border-line/60">
                                <td className="py-1.5 pr-3 font-medium text-ink">
                                  {item.rawMaterialName}
                                </td>
                                <td className="py-1.5 pr-3 text-muted-foreground">
                                  {formatNumber(item.qtyRequired)} {item.usageUnit}
                                </td>
                                <td className="py-1.5 pr-3 text-muted-foreground">
                                  {formatUnitCostCents(item.avgUnitCostCents)} /{" "}
                                  {item.usageUnit}
                                </td>
                                <td className="py-1.5 text-right font-semibold text-ink">
                                  {formatRupiah(
                                    Math.round(item.subtotalCostCents / 100),
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </details>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<ClipboardList className="size-5" />}
            title="Tidak ada produk ditemukan"
            description="Ubah unit usaha, kata kunci, atau matikan filter Belum ada resep."
          />
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <Coins className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Estimasi HPP dihitung dari <strong>harga rata-rata bahan saat ini</strong>.
          Menerapkan ke HPP produk akan mencatat perubahan di audit log, sehingga
          histori koreksi tetap terlacak.
        </p>
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => {
          if (!saving) setEditing(null);
        }}
        title={editing?.recipe ? "Ubah resep produk" : "Atur resep produk"}
        description={
          editing
            ? `${editing.name} — isi komposisi bahan untuk satu batch produksi.`
            : undefined
        }
        size="lg"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setEditing(null)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="recipe-form"
              className="flex-1"
              loading={saving}
            >
              Simpan resep
            </Button>
          </div>
        }
      >
        {editing ? (
          <form id="recipe-form" onSubmit={submit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label="Jumlah hasil per batch"
                htmlFor="recipe-yield"
                required
                error={fields.batchYield}
                hint="Mis. 50 bila 1 kali masak menghasilkan 50 pcs."
              >
                <Input
                  id="recipe-yield"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={batchYield}
                  onChange={(event) => setBatchYield(event.target.value)}
                />
              </Field>
              <Field
                label="Catatan resep"
                htmlFor="recipe-notes"
                optional
                error={fields.notes}
              >
                <Input
                  id="recipe-notes"
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="mis. Versi pedas, takaran air"
                  maxLength={300}
                />
              </Field>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    Bahan per batch
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Masukkan kebutuhan dalam satuan pakai bahan.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={addItem}
                  className="shrink-0"
                >
                  <CirclePlus className="size-3.5" />
                  Tambah bahan
                </Button>
              </div>

              <div className="space-y-2.5">
                {items.map((item, index) => {
                  const material = materialById.get(item.rawMaterialId);
                  const qty = Number(item.qtyRequired) || 0;
                  const subtotalCents = material
                    ? qty * material.avgUnitCostCents
                    : 0;
                  const rowError =
                    fields[`items.${index}.rawMaterialId`] ??
                    fields[`items.${index}.qtyRequired`];

                  return (
                    <div
                      key={item.key}
                      className="rounded-xl border border-line bg-white p-3"
                    >
                      <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)_auto]">
                        <div>
                          <label
                            htmlFor={`recipe-material-${item.key}`}
                            className="mb-1 block text-xs font-semibold text-muted-foreground"
                          >
                            Bahan
                          </label>
                          <Select
                            id={`recipe-material-${item.key}`}
                            value={item.rawMaterialId}
                            onChange={(event) =>
                              patchItem(item.key, {
                                rawMaterialId: event.target.value,
                              })
                            }
                            className="min-h-10 rounded-lg text-xs"
                          >
                            <option value="">Pilih bahan</option>
                            {rawMaterials.map((option) => (
                              <option
                                key={option.id}
                                value={option.id}
                                disabled={
                                  option.id !== item.rawMaterialId &&
                                  items.some(
                                    (other) =>
                                      other.key !== item.key &&
                                      other.rawMaterialId === option.id,
                                  )
                                }
                              >
                                {option.name} ({option.usageUnit})
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label
                            htmlFor={`recipe-qty-${item.key}`}
                            className="mb-1 block text-xs font-semibold text-muted-foreground"
                          >
                            Kebutuhan{" "}
                            {material ? `(${material.usageUnit})` : ""}
                          </label>
                          <Input
                            id={`recipe-qty-${item.key}`}
                            type="number"
                            inputMode="numeric"
                            min={1}
                            value={item.qtyRequired}
                            onChange={(event) =>
                              patchItem(item.key, {
                                qtyRequired: event.target.value,
                              })
                            }
                            placeholder="100"
                            className="min-h-10 rounded-lg text-xs"
                          />
                        </div>
                        <div className="flex items-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="min-h-10 text-berry hover:bg-berry-soft"
                            disabled={items.length <= 1}
                            onClick={() => removeItem(item.key)}
                            aria-label="Hapus bahan"
                          >
                            <Trash2 className="size-4" />
                          </Button>
                        </div>
                      </div>

                      {material ? (
                        <p className="mt-2 rounded-lg bg-[#fffaf3] px-2.5 py-1.5 text-xs text-muted-foreground">
                          Biaya rata-rata{" "}
                          <strong className="text-ink">
                            {formatUnitCostCents(material.avgUnitCostCents)}
                          </strong>{" "}
                          / {material.usageUnit} · subtotal{" "}
                          <strong className="text-ink">
                            {formatRupiah(Math.round(subtotalCents / 100))}
                          </strong>
                        </p>
                      ) : null}

                      {rowError ? (
                        <p className="mt-1.5 text-xs font-semibold text-berry">
                          {rowError}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              {fields.items ? (
                <p className="text-xs font-semibold text-berry">{fields.items}</p>
              ) : null}
            </div>

            <div className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Total 1 batch</p>
                <p className="font-display text-base font-bold text-ink">
                  {formatRupiah(previewSummary.totalBatchCostRupiah)}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5">
                <p className="text-xs text-muted-foreground">HPP per unit</p>
                <p className="font-display text-base font-bold text-ink">
                  {formatRupiah(previewSummary.unitHppRupiah)}
                </p>
              </div>
              <div className="rounded-xl border border-line bg-[#fffaf3] px-3 py-2.5">
                <p className="text-xs text-muted-foreground">Yield batch</p>
                <p className="font-display text-base font-bold text-ink">
                  {formatNumber(Number(batchYield) || 1)} pcs
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-xl border border-line px-3.5 py-3">
              <label
                htmlFor="recipe-sync-hpp"
                className="min-w-0 cursor-pointer"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <input
                    id="recipe-sync-hpp"
                    type="checkbox"
                    checked={syncHpp}
                    onChange={(event) => setSyncHpp(event.target.checked)}
                    className="size-4 shrink-0 accent-[#c05621]"
                  />
                  Sekaligus perbarui HPP produk
                </span>
                <span className="mt-0.5 block pl-6 text-xs leading-relaxed text-muted-foreground">
                  HPP master akan diubah menjadi estimasi resep dan dicatat di
                  audit log.
                </span>
              </label>
            </div>

            {formError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
