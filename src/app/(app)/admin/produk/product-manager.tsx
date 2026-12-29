"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CircleAlert,
  CirclePlus,
  Cookie,
  Pencil,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import {
  categoryMeta,
  cn,
  formatDate,
  formatRupiah,
  PRODUCT_CATEGORIES,
} from "@/lib/format";
import type { ProductRow } from "@/queries";
import type { BusinessUnitListItem } from "@/queries/business-units";

type ProductForm = {
  name: string;
  category: string;
  sellPrice: number;
  hpp: number;
  /** String kosong berarti produk bersama (tanpa unit usaha). */
  businessUnitId: string;
  isActive: boolean;
};

type ProductResponse = {
  product: {
    id: string;
    name: string;
    category: string;
    sellPrice: number;
    hpp: number;
    businessUnitId?: string | null;
    isActive?: boolean;
  };
};

const emptyForm: ProductForm = {
  name: "",
  category: "Gorengan",
  sellPrice: 0,
  hpp: 0,
  businessUnitId: "",
  isActive: true,
};

/** Margin % aman dari NaN/Infinity saat harga jual 0. */
function marginPercent(sellPrice: number, hpp: number) {
  return sellPrice > 0 ? ((sellPrice - hpp) / sellPrice) * 100 : 0;
}

function formatMargin(sellPrice: number, hpp: number) {
  if (sellPrice <= 0) return "—";
  return `${marginPercent(sellPrice, hpp).toFixed(1)}%`;
}

export function ProductManager({
  initialProducts,
  businessUnits,
  doughByProduct,
}: {
  initialProducts: ProductRow[];
  businessUnits: BusinessUnitListItem[];
  /** Nama adonan per id produk; HPP produk ini dihitung dari produksi. */
  doughByProduct: Record<string, string>;
}) {
  const router = useRouter();
  const [products, setProducts] = useState(initialProducts);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Semua");
  const [businessUnitFilter, setBusinessUnitFilter] = useState("ALL");
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductRow | null>(null);
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const editingDough = editing ? doughByProduct[editing.id] : undefined;
  const activeCount = products.filter((product) => product.isActive).length;
  const categoryCount = new Set(products.map((product) => product.category)).size;
  const formProfit = form.sellPrice - form.hpp;
  const formBelowCost = form.hpp > form.sellPrice;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return products.filter((product) => {
      const matchesCategory =
        categoryFilter === "Semua" || product.category === categoryFilter;
      const matchesUnit =
        businessUnitFilter === "ALL" ||
        (businessUnitFilter === "SHARED"
          ? product.businessUnitId === null
          : product.businessUnitId === businessUnitFilter);
      const matchesQuery =
        !query || product.name.toLowerCase().includes(query);
      return matchesCategory && matchesUnit && matchesQuery;
    });
  }, [products, search, categoryFilter, businessUnitFilter]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(product: ProductRow) {
    setEditing(product);
    setForm({
      name: product.name,
      category: product.category,
      sellPrice: product.sellPrice,
      hpp: product.hpp,
      businessUnitId: product.businessUnitId ?? "",
      isActive: product.isActive,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFields({});

    const payload = {
      name: form.name,
      category: form.category,
      sellPrice: form.sellPrice,
      // HPP dari adonan tidak dikirim agar tidak menimpa hasil produksi terbaru.
      hpp: editingDough ? undefined : form.hpp,
      businessUnitId: form.businessUnitId || null,
    };

    const result = editing
      ? await apiRequest<ProductResponse>(`/api/admin/products/${editing.id}`, {
          method: "PATCH",
          json: { ...payload, isActive: form.isActive },
        })
      : await apiRequest<ProductResponse>("/api/products", {
          method: "POST",
          json: payload,
        });

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = result.data.product;
    const savedUnit = businessUnits.find(
      (unit) => unit.id === saved.businessUnitId,
    );
    if (editing) {
      setProducts((current) =>
        current.map((product) =>
          product.id === editing.id
            ? {
                ...product,
                ...saved,
                isActive: saved.isActive ?? product.isActive,
                businessUnitId: saved.businessUnitId ?? null,
                businessUnitName: savedUnit?.name ?? null,
                businessUnitCode: savedUnit?.code ?? null,
              }
            : product,
        ),
      );
      toast.success("Produk diperbarui.");
    } else {
      setProducts((current) =>
        [
          ...current,
          {
            ...saved,
            isActive: saved.isActive ?? true,
            businessUnitId: saved.businessUnitId ?? null,
            businessUnitName: savedUnit?.name ?? null,
            businessUnitCode: savedUnit?.code ?? null,
            createdAt: new Date().toISOString(),
            createdByName: null,
          },
        ].sort(
          (a, b) =>
            a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
        ),
      );
      toast.success("Produk baru ditambahkan.");
    }
    setModalOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <Cookie className="size-3.5" />
            Master produk
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Produk & harga
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Atur daftar snack dan minuman. Harga jual tetap bisa disesuaikan
            staff saat membuka shift.
          </p>
        </div>
        <Button
          size="sm"
          onClick={openCreate}
          className="min-h-11 w-fit text-sm sm:min-h-9"
        >
          <CirclePlus className="size-4" />
          Tambah produk
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-[#f8f1e8] text-[#8d7662]">
            <Cookie className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Total produk</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {products.length}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-leaf-soft text-leaf">
            <Cookie className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Aktif</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {activeCount}
            </p>
          </div>
        </div>
        <div className="card-flat flex items-center gap-2.5 p-3">
          <span className="grid size-8 place-items-center rounded-lg bg-sun-soft text-[#a77505]">
            <Cookie className="size-4" />
          </span>
          <div>
            <p className="text-xs font-semibold text-muted-foreground">Kategori</p>
            <p className="font-display text-lg leading-tight font-bold text-ink">
              {categoryCount}
            </p>
          </div>
        </div>
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:p-4">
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
              value={businessUnitFilter}
              onChange={(event) => setBusinessUnitFilter(event.target.value)}
              className="min-h-10 w-[150px] rounded-lg text-xs"
              aria-label="Filter unit usaha"
            >
              <option value="ALL">Semua unit</option>
              <option value="SHARED">Semua usaha (bersama)</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </Select>
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {["Semua", ...PRODUCT_CATEGORIES].map((category) => (
                <button
                  key={category}
                  type="button"
                  onClick={() => setCategoryFilter(category)}
                  className={cn(
                    "inline-flex min-h-10 shrink-0 items-center rounded-full border px-3 text-xs font-semibold transition",
                    categoryFilter === category
                      ? "border-espresso bg-espresso text-white"
                      : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                  )}
                >
                  {category}
                </button>
              ))}
            </div>
          </div>
        </div>

        {filtered.length > 0 ? (
          <div className="grid gap-2.5 p-3.5 sm:grid-cols-2 sm:p-4 lg:grid-cols-3">
            {filtered.map((product) => {
              const meta = categoryMeta(product.category);
              const profit = product.sellPrice - product.hpp;
              const belowCost = product.hpp > product.sellPrice;
              return (
                <div
                  key={product.id}
                  className={cn(
                    "group flex flex-col rounded-2xl border border-line bg-white p-3.5 transition hover:border-[#d8c5b4] hover:shadow-sm",
                    !product.isActive && "opacity-70",
                  )}
                >
                  <div className="flex items-start gap-2.5">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#fff7ed] text-lg">
                      {meta.emoji}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-1.5">
                        <p className="line-clamp-2 text-sm leading-snug font-bold text-ink">
                          {product.name}
                        </p>
                        <Badge
                          tone={product.isActive ? "success" : "danger"}
                          dot
                          className="shrink-0"
                        >
                          {product.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <p className="text-xs text-muted-foreground">
                          {product.category}
                        </p>
                        <Badge
                          tone={product.businessUnitId ? "brand" : "neutral"}
                          className="px-1.5 py-0.5 text-xs"
                        >
                          <Building2 className="size-3" />
                          {product.businessUnitName ?? "Semua usaha"}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <div>
                      <p className="text-xs text-muted-foreground">Harga jual</p>
                      <p className="mt-0.5 font-display text-lg font-bold text-ink">
                        {formatRupiah(product.sellPrice)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xs text-muted-foreground">HPP</p>
                      <p className="mt-0.5 text-sm font-bold text-muted-foreground">
                        {formatRupiah(product.hpp)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(product)}
                    className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-lg border border-line px-3 text-sm font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink sm:min-h-9"
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </button>
                  <div
                    className={cn(
                      "mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-1.5",
                      belowCost ? "bg-berry-soft/60" : "bg-[#fffaf3]",
                    )}
                  >
                    <span className="text-xs text-muted-foreground">
                      Laba/unit{" "}
                      <strong
                        className={cn(
                          "font-semibold",
                          belowCost ? "text-berry" : "text-ink",
                        )}
                      >
                        {formatRupiah(profit)}
                      </strong>
                    </span>
                    <Badge
                      tone={
                        belowCost ? "danger" : product.hpp > 0 ? "success" : "neutral"
                      }
                      className="px-1.5 py-0.5 text-xs"
                    >
                      Margin {formatMargin(product.sellPrice, product.hpp)}
                    </Badge>
                  </div>
                  <p className="mt-2.5 border-t border-dashed border-line pt-2 text-xs text-muted-foreground">
                    Ditambahkan {formatDate(product.createdAt)}
                    {product.createdByName
                      ? ` · ${product.createdByName}`
                      : ""}
                  </p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Cookie className="size-5" />}
              title="Tidak ada produk ditemukan"
              description={
                products.length === 0
                  ? "Tambahkan produk pertama agar staff bisa mulai berjualan."
                  : "Coba kata kunci atau kategori lain."
              }
              action={
                products.length === 0 ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah produk
                  </Button>
                ) : null
              }
            />
          </div>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Staff juga bisa menambahkan produk baru langsung dari langkah stok
          saat buka shift. Setelah itu produk akan muncul di master ini dan bisa
          dirapikan admin.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit produk" : "Tambah produk baru"}
        description={
          editing
            ? "Perbarui nama, kategori, harga, atau status produk."
            : "Produk akan langsung tersedia untuk dipilih saat buka shift."
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button type="submit" form="product-form" className="flex-1" loading={saving}>
              {editing ? "Simpan" : "Tambah produk"}
            </Button>
          </div>
        }
      >
        <form id="product-form" onSubmit={submitForm} className="space-y-3.5">
          <Field
            label="Nama produk"
            htmlFor="product-name"
            required
            error={fields.name}
          >
            <Input
              id="product-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="mis. Cireng Bumbu Rujak"
              autoFocus
              maxLength={80}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label="Kategori"
              htmlFor="product-category"
              required
              error={fields.category}
            >
              <Select
                id="product-category"
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    category: event.target.value,
                  }))
                }
              >
                {PRODUCT_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Harga jual"
              htmlFor="product-price"
              required
              error={fields.sellPrice}
            >
              <MoneyInput
                id="product-price"
                value={form.sellPrice}
                onValueChange={(value) =>
                  setForm((current) => ({ ...current, sellPrice: value }))
                }
                placeholder="10.000"
              />
            </Field>
          </div>

          <Field
            label="Unit usaha"
            htmlFor="product-unit"
            hint="Pilih Semua usaha untuk produk bersama yang tampil di semua unit."
            error={fields.businessUnitId}
          >
            <Select
              id="product-unit"
              value={form.businessUnitId}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  businessUnitId: event.target.value,
                }))
              }
            >
              <option value="">Semua usaha (produk bersama)</option>
              {businessUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                  {unit.isActive ? "" : " (nonaktif)"}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label="HPP (Harga Modal)"
            htmlFor="product-hpp"
            error={fields.hpp}
            hint={
              editingDough
                ? `Dihitung otomatis dari ${editingDough} saat produksi dicatat.`
                : "Kosongkan bila belum diketahui. HPP dipakai untuk hitung laba kotor."
            }
          >
            <MoneyInput
              id="product-hpp"
              disabled={Boolean(editingDough)}
              value={form.hpp}
              onValueChange={(value) =>
                setForm((current) => ({ ...current, hpp: value }))
              }
              placeholder="0"
            />
          </Field>

          <div
            className={cn(
              "rounded-xl border px-3.5 py-3",
              formBelowCost
                ? "border-[#e9c98f] bg-sun-soft/40"
                : "border-line bg-[#fffaf3]",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Estimasi laba / unit
                </p>
                <p
                  className={cn(
                    "mt-0.5 font-display text-lg font-bold",
                    formBelowCost ? "text-berry" : "text-leaf",
                  )}
                >
                  {formatRupiah(formProfit)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-semibold text-ink">Margin</p>
                <p
                  className={cn(
                    "mt-0.5 font-display text-lg font-bold",
                    formBelowCost ? "text-berry" : "text-ink",
                  )}
                >
                  {formatMargin(form.sellPrice, form.hpp)}
                </p>
              </div>
            </div>
            {formBelowCost ? (
              <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-[#8a6107]">
                <CircleAlert className="mt-0.5 size-3 shrink-0" />
                HPP lebih tinggi dari harga jual. Produk ini berpotensi rugi
                setiap terjual.
              </p>
            ) : null}
          </div>

          {editing ? (
            <div className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">
                  Produk aktif
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Produk nonaktif tidak muncul saat buka shift.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={form.isActive}
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    isActive: !current.isActive,
                  }))
                }
                className={cn(
                  "relative h-6 w-11 rounded-full transition",
                  form.isActive ? "bg-leaf" : "bg-[#d9ccbe]",
                )}
              >
                <span
                  className={cn(
                    "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition",
                    form.isActive && "translate-x-5",
                  )}
                />
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
