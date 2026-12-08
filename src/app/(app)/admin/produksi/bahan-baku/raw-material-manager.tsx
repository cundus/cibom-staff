"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes,
  Building2,
  CircleAlert,
  CirclePlus,
  ClipboardList,
  Coins,
  Pencil,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatCard } from "@/components/ui/stat-card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiRequest } from "@/lib/client-api";
import { cn, formatNumber, formatRupiah } from "@/lib/format";
import {
  RAW_MATERIAL_CATEGORIES,
  type RawMaterialCategory,
  formatStockQty,
  formatUnitCostCents,
  inventoryValueCents,
  isLowStock,
  parseRupiahToCents,
  rawMaterialCategoryLabel,
} from "@/lib/inventory";
import type { RawMaterialRow } from "@/queries/raw-materials";
import type { BusinessUnitListItem } from "@/queries/business-units";

type RawMaterialForm = {
  name: string;
  category: RawMaterialCategory;
  /** String kosong berarti bahan bersama lintas unit usaha. */
  businessUnitId: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: string;
  minStockQty: string;
  /** Biaya rata-rata per satuan pakai dalam rupiah (boleh desimal). */
  avgUnitCost: string;
  isActive: boolean;
};

type RawMaterialApiRow = {
  id: string;
  name: string;
  category: RawMaterialCategory;
  businessUnitId: string | null;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  stockQty: number;
  minStockQty: number;
  avgUnitCostCents: number;
  isActive: boolean;
};

type RawMaterialResponse = {
  rawMaterial: RawMaterialApiRow;
};

const CATEGORY_TONE: Record<
  RawMaterialCategory,
  "brand" | "warning" | "dark"
> = {
  MAIN: "brand",
  CONSUMABLE: "warning",
  PACKAGING: "dark",
};

const emptyForm: RawMaterialForm = {
  name: "",
  category: "MAIN",
  businessUnitId: "",
  purchaseUnit: "kg",
  usageUnit: "gram",
  conversionFactor: "1000",
  minStockQty: "0",
  avgUnitCost: "0",
  isActive: true,
};

function centsToInput(cents: number) {
  const value = Number(cents ?? 0) / 100;
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(".", ",");
}

function sortMaterials(rows: RawMaterialRow[]) {
  return [...rows].sort(
    (a, b) =>
      a.category.localeCompare(b.category) ||
      a.name.localeCompare(b.name, "id"),
  );
}

export function RawMaterialManager({
  initialMaterials,
  businessUnits,
  canManage,
}: {
  initialMaterials: RawMaterialRow[];
  businessUnits: BusinessUnitListItem[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [materials, setMaterials] = useState(initialMaterials);
  const [search, setSearch] = useState("");
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RawMaterialRow | null>(null);
  const [form, setForm] = useState<RawMaterialForm>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [adjusting, setAdjusting] = useState<RawMaterialRow | null>(null);
  const [adjustQty, setAdjustQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustFields, setAdjustFields] = useState<Record<string, string>>({});
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const activeCount = materials.filter((material) => material.isActive).length;
  const lowStockCount = materials.filter(
    (material) =>
      material.isActive && isLowStock(material.stockQty, material.minStockQty),
  ).length;
  const inventoryValue = materials.reduce(
    (total, material) =>
      total + inventoryValueCents(material.stockQty, material.avgUnitCostCents),
    0,
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return materials.filter((material) => {
      const matchesUnit =
        unitFilter === "ALL" ||
        (unitFilter === "SHARED"
          ? material.businessUnitId === null
          : material.businessUnitId === unitFilter);
      const matchesCategory =
        categoryFilter === "ALL" || material.category === categoryFilter;
      const matchesLowStock =
        !lowStockOnly ||
        isLowStock(material.stockQty, material.minStockQty);
      const matchesQuery = !query || material.name.toLowerCase().includes(query);
      return matchesUnit && matchesCategory && matchesLowStock && matchesQuery;
    });
  }, [materials, search, unitFilter, categoryFilter, lowStockOnly]);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(material: RawMaterialRow) {
    setEditing(material);
    setForm({
      name: material.name,
      category: material.category,
      businessUnitId: material.businessUnitId ?? "",
      purchaseUnit: material.purchaseUnit,
      usageUnit: material.usageUnit,
      conversionFactor: String(material.conversionFactor),
      minStockQty: String(material.minStockQty),
      avgUnitCost: centsToInput(material.avgUnitCostCents),
      isActive: material.isActive,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openAdjust(material: RawMaterialRow) {
    setAdjusting(material);
    setAdjustQty(String(material.stockQty));
    setAdjustReason("");
    setAdjustFields({});
    setAdjustError(null);
  }

  function mergeSaved(saved: RawMaterialApiRow): RawMaterialRow {
    const unit = businessUnits.find((item) => item.id === saved.businessUnitId);
    const existing = materials.find((item) => item.id === saved.id);
    return {
      ...saved,
      businessUnitName: unit?.name ?? null,
      businessUnitCode: unit?.code ?? null,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdByName: existing?.createdByName ?? null,
    };
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFields({});

    const conversionFactor = Number(form.conversionFactor);
    const payload = {
      name: form.name,
      category: form.category,
      businessUnitId: form.businessUnitId || null,
      purchaseUnit: form.purchaseUnit,
      usageUnit: form.usageUnit,
      conversionFactor:
        Number.isFinite(conversionFactor) && conversionFactor > 0
          ? conversionFactor
          : 1,
      minStockQty: Number(form.minStockQty || 0),
      avgUnitCostCents: parseRupiahToCents(form.avgUnitCost),
    };

    const result = editing
      ? await apiRequest<RawMaterialResponse>(
          `/api/admin/raw-materials/${editing.id}`,
          { method: "PATCH", json: { ...payload, isActive: form.isActive } },
        )
      : await apiRequest<RawMaterialResponse>("/api/admin/raw-materials", {
          method: "POST",
          json: payload,
        });

    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = mergeSaved(result.data.rawMaterial);
    if (editing) {
      setMaterials((current) =>
        sortMaterials(
          current.map((material) =>
            material.id === editing.id ? saved : material,
          ),
        ),
      );
      toast.success("Bahan baku diperbarui.");
    } else {
      setMaterials((current) => sortMaterials([...current, saved]));
      toast.success("Bahan baku baru ditambahkan.");
    }
    setModalOpen(false);
    router.refresh();
  }

  async function submitAdjust(event: React.FormEvent) {
    event.preventDefault();
    if (!adjusting) return;
    setAdjustSaving(true);
    setAdjustError(null);
    setAdjustFields({});

    const newStockQty = Number(adjustQty);
    const result = await apiRequest<RawMaterialResponse>(
      `/api/admin/raw-materials/${adjusting.id}/adjust`,
      {
        method: "POST",
        json: {
          newStockQty: Number.isFinite(newStockQty) ? newStockQty : 0,
          reason: adjustReason,
        },
      },
    );

    setAdjustSaving(false);

    if (!result.ok) {
      setAdjustError(result.error);
      setAdjustFields(result.fields ?? {});
      return;
    }

    const saved = result.data.rawMaterial;
    setMaterials((current) =>
      current.map((material) =>
        material.id === saved.id
          ? {
              ...material,
              stockQty: saved.stockQty,
              avgUnitCostCents: saved.avgUnitCostCents,
              updatedAt: new Date().toISOString(),
            }
          : material,
      ),
    );
    toast.success("Stok fisik berhasil disesuaikan.");
    setAdjusting(null);
    router.refresh();
  }

  const conversionPreview = (() => {
    const factor = Number(form.conversionFactor);
    if (!Number.isFinite(factor) || factor <= 0) return null;
    const purchase = form.purchaseUnit.trim() || "satuan beli";
    const usage = form.usageUnit.trim() || "satuan pakai";
    return `1 ${purchase} = ${formatNumber(factor)} ${usage}`;
  })();

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <Boxes className="size-3.5" />
            Inventori dapur
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Bahan baku & pendukung
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Kelola bahan utama, bahan pendukung, dan kemasan beserta satuan
            beli/pakai, batas stok minimum, dan harga rata-rata per satuan pakai.
          </p>
        </div>
        {canManage ? (
          <Button
            size="sm"
            onClick={openCreate}
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <CirclePlus className="size-4" />
            Tambah bahan
          </Button>
        ) : null}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-3">
        <StatCard
          label="Bahan aktif"
          value={activeCount}
          hint={`${materials.length} bahan terdaftar`}
          icon={<Boxes className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Stok menipis"
          value={lowStockCount}
          hint="Stok ≤ batas minimum"
          icon={<CircleAlert className="size-4" />}
          accent="sun"
        />
        <StatCard
          label="Nilai persediaan"
          value={formatRupiah(Math.round(inventoryValue / 100))}
          hint="Estimasi stok × biaya rata-rata"
          icon={<Coins className="size-4" />}
          accent="leaf"
        />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari bahan baku..."
              className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
              aria-label="Cari bahan baku"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Select
              value={unitFilter}
              onChange={(event) => setUnitFilter(event.target.value)}
              className="min-h-10 w-[145px] rounded-lg text-xs"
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
            <Select
              value={categoryFilter}
              onChange={(event) => setCategoryFilter(event.target.value)}
              className="min-h-10 w-[155px] rounded-lg text-xs"
              aria-label="Filter kategori"
            >
              <option value="ALL">Semua kategori</option>
              {RAW_MATERIAL_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {rawMaterialCategoryLabel(category)}
                </option>
              ))}
            </Select>
            <button
              type="button"
              onClick={() => setLowStockOnly((current) => !current)}
              aria-pressed={lowStockOnly}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition",
                lowStockOnly
                  ? "border-[#e9c98f] bg-sun-soft text-[#8a6107]"
                  : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
              )}
            >
              <CircleAlert className="size-3.5" />
              Stok menipis
            </button>
          </div>
        </div>

        {filtered.length > 0 ? (
          <Table className="min-w-[880px] text-sm">
            <TableHeader>
              <TableRow className="bg-[#fffaf3] hover:bg-[#fffaf3]">
                <TableHead className="px-4 py-3">Nama bahan</TableHead>
                <TableHead className="px-3 py-3">Kategori</TableHead>
                <TableHead className="px-3 py-3">Stok saat ini</TableHead>
                <TableHead className="px-3 py-3">Harga rata-rata</TableHead>
                <TableHead className="px-3 py-3">Status</TableHead>
                {canManage ? (
                  <TableHead className="px-4 py-3 text-right">Aksi</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((material) => {
                const low = isLowStock(
                  material.stockQty,
                  material.minStockQty,
                );
                const empty = material.stockQty <= 0;
                return (
                  <TableRow
                    key={material.id}
                    className={cn(!material.isActive && "opacity-60")}
                  >
                    <TableCell className="px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="font-semibold text-ink">
                          {material.name}
                        </span>
                        <Badge
                          tone={material.businessUnitId ? "brand" : "neutral"}
                          className="w-fit px-1.5 py-0.5 text-xs"
                        >
                          <Building2 className="size-3" />
                          {material.businessUnitName ?? "Umum / semua usaha"}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <Badge
                        tone={CATEGORY_TONE[material.category]}
                        className="px-2 py-0.5 text-xs"
                      >
                        {rawMaterialCategoryLabel(material.category)}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span
                          className={cn(
                            "font-semibold",
                            empty
                              ? "text-berry"
                              : low
                                ? "text-[#a77505]"
                                : "text-ink",
                          )}
                        >
                          {formatStockQty(
                            material.stockQty,
                            material.conversionFactor,
                            material.usageUnit,
                            material.purchaseUnit,
                          )}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          Min.{" "}
                          {formatStockQty(
                            material.minStockQty,
                            material.conversionFactor,
                            material.usageUnit,
                            material.purchaseUnit,
                          )}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-semibold text-ink">
                          {formatUnitCostCents(material.avgUnitCostCents)}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          per {material.usageUnit}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <Badge
                          tone={material.isActive ? "success" : "danger"}
                          dot
                        >
                          {material.isActive ? "Aktif" : "Nonaktif"}
                        </Badge>
                        {low && material.isActive ? (
                          <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                            {empty ? "Stok habis" : "Stok menipis"}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    {canManage ? (
                      <TableCell className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEdit(material)}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink"
                          >
                            <Pencil className="size-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => openAdjust(material)}
                            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink"
                          >
                            <ClipboardList className="size-3.5" />
                            Stock opname
                          </button>
                        </div>
                      </TableCell>
                    ) : null}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Boxes className="size-5" />}
              title="Tidak ada bahan ditemukan"
              description={
                materials.length === 0
                  ? "Tambahkan bahan pertama agar resep dan produksi bisa dicatat."
                  : "Coba ubah unit usaha, kategori, status stok, atau kata kunci."
              }
              action={
                materials.length === 0 && canManage ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah bahan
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
          Stok disimpan dalam satuan pakai (mis. gram/ml/pcs) agar pemakaian
          resep presisi. Gunakan <strong>Stock opname</strong> saat hitung fisik
          berbeda dengan sistem; selisih dan alasannya tercatat di audit log.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit bahan baku" : "Tambah bahan baku"}
        description={
          editing
            ? "Perbarui identitas, satuan, batas stok, atau status bahan."
            : "Bahan baru mulai dengan stok 0; catat stok awal lewat stock opname."
        }
        size="md"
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
            <Button
              type="submit"
              form="raw-material-form"
              className="flex-1"
              loading={saving}
            >
              {editing ? "Simpan" : "Tambah bahan"}
            </Button>
          </div>
        }
      >
        <form
          id="raw-material-form"
          onSubmit={submitForm}
          className="space-y-3.5"
        >
          <Field
            label="Nama bahan"
            htmlFor="raw-material-name"
            required
            error={fields.name}
          >
            <Input
              id="raw-material-name"
              value={form.name}
              onChange={(event) =>
                setForm((current) => ({ ...current, name: event.target.value }))
              }
              placeholder="mis. Minyak Goreng"
              autoFocus
              maxLength={80}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Kategori"
              htmlFor="raw-material-category"
              required
              error={fields.category}
            >
              <Select
                id="raw-material-category"
                value={form.category}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    category: event.target.value as RawMaterialCategory,
                  }))
                }
              >
                {RAW_MATERIAL_CATEGORIES.map((category) => (
                  <option key={category} value={category}>
                    {rawMaterialCategoryLabel(category)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Unit usaha"
              htmlFor="raw-material-unit"
              error={fields.businessUnitId}
              hint="Pilih Umum untuk bahan bersama."
            >
              <Select
                id="raw-material-unit"
                value={form.businessUnitId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    businessUnitId: event.target.value,
                  }))
                }
              >
                <option value="">Umum / semua usaha</option>
                {businessUnits.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                    {unit.isActive ? "" : " (nonaktif)"}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label="Satuan beli"
              htmlFor="raw-material-purchase-unit"
              required
              error={fields.purchaseUnit}
            >
              <Input
                id="raw-material-purchase-unit"
                value={form.purchaseUnit}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    purchaseUnit: event.target.value,
                  }))
                }
                placeholder="kg"
                maxLength={20}
              />
            </Field>
            <Field
              label="Satuan pakai"
              htmlFor="raw-material-usage-unit"
              required
              error={fields.usageUnit}
            >
              <Input
                id="raw-material-usage-unit"
                value={form.usageUnit}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    usageUnit: event.target.value,
                  }))
                }
                placeholder="gram"
                maxLength={20}
              />
            </Field>
            <Field
              label="Rasio konversi"
              htmlFor="raw-material-conversion"
              required
              error={fields.conversionFactor}
            >
              <Input
                id="raw-material-conversion"
                type="number"
                inputMode="numeric"
                min={1}
                value={form.conversionFactor}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    conversionFactor: event.target.value,
                  }))
                }
                placeholder="1000"
              />
            </Field>
          </div>

          {conversionPreview ? (
            <p className="rounded-lg bg-[#fffaf3] px-3 py-2 text-xs text-muted-foreground">
              Konversi: <strong className="text-ink">{conversionPreview}</strong>
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Stok minimum"
              htmlFor="raw-material-min-stock"
              error={fields.minStockQty}
              hint={`Dalam satuan pakai (${form.usageUnit || "satuan pakai"}).`}
            >
              <Input
                id="raw-material-min-stock"
                type="number"
                inputMode="numeric"
                min={0}
                value={form.minStockQty}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    minStockQty: event.target.value,
                  }))
                }
                placeholder="0"
              />
            </Field>
            <Field
              label="Harga rata-rata"
              htmlFor="raw-material-avg-cost"
              error={fields.avgUnitCostCents}
              hint={`Rupiah per 1 ${form.usageUnit || "satuan pakai"}.`}
            >
              <div className="relative flex items-center rounded-xl border border-line bg-white transition focus-within:border-brand focus-within:ring-4 focus-within:ring-brand/10 hover:border-[#dccbbb]">
                <span className="shrink-0 pl-3.5 text-sm font-semibold text-muted-foreground">
                  Rp
                </span>
                <input
                  id="raw-material-avg-cost"
                  inputMode="decimal"
                  value={form.avgUnitCost}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      avgUnitCost: event.target.value,
                    }))
                  }
                  placeholder="0"
                  className="min-h-11 w-full min-w-0 bg-transparent pr-3.5 pl-2 text-base font-semibold text-ink outline-none placeholder:font-normal placeholder:text-[#b9a899] sm:min-h-10 sm:text-sm"
                />
              </div>
            </Field>
          </div>

          {editing ? (
            <div className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">Bahan aktif</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Bahan nonaktif tidak muncul di pilihan resep & belanja.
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

      <Modal
        open={Boolean(adjusting)}
        onClose={() => {
          if (!adjustSaving) setAdjusting(null);
        }}
        title="Stock opname"
        description={
          adjusting
            ? `Sesuaikan stok fisik ${adjusting.name} dengan hasil hitung di dapur.`
            : undefined
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setAdjusting(null)}
              disabled={adjustSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="raw-material-adjust-form"
              className="flex-1"
              loading={adjustSaving}
            >
              Simpan stok
            </Button>
          </div>
        }
      >
        {adjusting ? (
          <form
            id="raw-material-adjust-form"
            onSubmit={submitAdjust}
            className="space-y-3.5"
          >
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Stok sistem saat ini
              </p>
              <p className="mt-1 text-base font-bold text-ink">
                {formatStockQty(
                  adjusting.stockQty,
                  adjusting.conversionFactor,
                  adjusting.usageUnit,
                  adjusting.purchaseUnit,
                )}
              </p>
            </div>

            <Field
              label="Stok fisik hasil hitung"
              htmlFor="raw-material-adjust-qty"
              required
              error={adjustFields.newStockQty}
              hint={`Dalam satuan pakai (${adjusting.usageUnit}).`}
            >
              <Input
                id="raw-material-adjust-qty"
                type="number"
                inputMode="numeric"
                min={0}
                value={adjustQty}
                onChange={(event) => setAdjustQty(event.target.value)}
                autoFocus
              />
            </Field>

            <Field
              label="Alasan penyesuaian"
              htmlFor="raw-material-adjust-reason"
              required
              error={adjustFields.reason}
              hint="Mis. selisih hitung fisik, bahan tumpah, atau koreksi input."
            >
              <Textarea
                id="raw-material-adjust-reason"
                value={adjustReason}
                onChange={(event) => setAdjustReason(event.target.value)}
                placeholder="Tulis alasan minimal 5 karakter..."
                maxLength={300}
              />
            </Field>

            {adjustError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{adjustError}</span>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
