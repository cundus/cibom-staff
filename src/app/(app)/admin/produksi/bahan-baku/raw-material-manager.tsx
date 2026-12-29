"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Boxes,
  Building2,
  CircleAlert,
  CirclePlus,
  Pencil,
  Search,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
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
import { cn, formatNumber } from "@/lib/format";
import {
  RAW_MATERIAL_CATEGORIES,
  RAW_MATERIAL_USED_IN,
  RAW_MATERIAL_USED_IN_LABELS,
  WEIGHED_UNITS,
  type RawMaterialCategory,
  type RawMaterialUsedIn,
  isWeighedOnPurchase,
  rawMaterialCategoryLabel,
  standardUnitContent,
} from "@/lib/inventory";
import type { MaterialUnitRow } from "@/queries/material-units";
import type { RawMaterialRow } from "@/queries/raw-materials";
import type { BusinessUnitListItem } from "@/queries/business-units";
import { UnitManagerModal } from "./unit-manager-modal";

type RawMaterialForm = {
  name: string;
  category: RawMaterialCategory;
  usedIn: RawMaterialUsedIn;
  /** String kosong berarti bahan bersama lintas unit usaha. */
  businessUnitId: string;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: string;
  /** Isi tidak tetap: ditimbang tiap belanja dan dicatat dalam gram. */
  weighed: boolean;
  isActive: boolean;
};

type RawMaterialApiRow = {
  id: string;
  name: string;
  category: RawMaterialCategory;
  usedIn: RawMaterialUsedIn;
  isComplete: boolean;
  businessUnitId: string | null;
  purchaseUnit: string;
  usageUnit: string;
  conversionFactor: number;
  stockQty: number;
  kitchenStockQty: number;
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
  SEASONING: "warning",
  OIL: "warning",
  PACKAGING: "dark",
  CONSUMABLE: "dark",
};

const emptyForm: RawMaterialForm = {
  name: "",
  category: "MAIN",
  usedIn: "KITCHEN",
  businessUnitId: "",
  purchaseUnit: "",
  usageUnit: "",
  conversionFactor: "",
  weighed: false,
  isActive: true,
};

function sortMaterials(rows: RawMaterialRow[]) {
  return [...rows].sort(
    (a, b) =>
      RAW_MATERIAL_CATEGORIES.indexOf(a.category) -
        RAW_MATERIAL_CATEGORIES.indexOf(b.category) ||
      a.name.localeCompare(b.name, "id"),
  );
}

export function RawMaterialManager({
  initialMaterials,
  businessUnits,
  initialUnits,
  canEditMaster,
}: {
  initialMaterials: RawMaterialRow[];
  businessUnits: BusinessUnitListItem[];
  initialUnits: MaterialUnitRow[];
  /** Tambah dan lengkapi data barang. */
  canEditMaster: boolean;
}) {
  const router = useRouter();
  const [materials, setMaterials] = useState(() =>
    sortMaterials(initialMaterials),
  );
  const [units, setUnits] = useState(initialUnits);
  const [unitsOpen, setUnitsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [usedInFilter, setUsedInFilter] = useState("ALL");
  const [incompleteOnly, setIncompleteOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<RawMaterialRow | null>(null);
  const [form, setForm] = useState<RawMaterialForm>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const activeCount = materials.filter((material) => material.isActive).length;
  const incompleteCount = materials.filter(
    (material) => material.isActive && !material.isComplete,
  ).length;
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
      // Barang untuk keduanya tetap muncul saat memfilter dapur atau outlet.
      const matchesUsedIn =
        usedInFilter === "ALL" ||
        material.usedIn === usedInFilter ||
        material.usedIn === "BOTH";
      const matchesIncomplete = !incompleteOnly || !material.isComplete;
      const matchesQuery = !query || material.name.toLowerCase().includes(query);
      return (
        matchesUnit &&
        matchesCategory &&
        matchesUsedIn &&
        matchesIncomplete &&
        matchesQuery
      );
    });
  }, [
    materials,
    search,
    unitFilter,
    categoryFilter,
    usedInFilter,
    incompleteOnly,
  ]);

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
      usedIn: material.usedIn,
      businessUnitId: material.businessUnitId ?? "",
      purchaseUnit: material.purchaseUnit,
      usageUnit: material.usageUnit,
      conversionFactor: material.isComplete
        ? String(material.conversionFactor)
        : "",
      weighed: material.isComplete && isWeighedOnPurchase(material),
      isActive: material.isActive,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  /** Satuan aktif, ditambah satuan lama barang ini bila sudah dinonaktifkan. */
  function unitOptions(current: string) {
    const names = units.filter((unit) => unit.isActive).map((unit) => unit.name);
    return current && !names.includes(current) ? [current, ...names] : names;
  }

  function chooseContentMode(weighed: boolean) {
    setForm((current) => ({
      ...current,
      weighed,
      purchaseUnit: weighed ? WEIGHED_UNITS.purchaseUnit : "",
      usageUnit: WEIGHED_UNITS.usageUnit,
      conversionFactor: weighed ? String(WEIGHED_UNITS.conversionFactor) : "",
    }));
  }

  /** kg dan liter punya isi pasti, jadi satuan hitung & isinya ikut terisi. */
  function choosePurchaseUnit(purchaseUnit: string) {
    const standard = standardUnitContent(purchaseUnit);
    setForm((current) => {
      if (standard) {
        return {
          ...current,
          purchaseUnit,
          usageUnit: standard.usageUnit,
          conversionFactor: String(standard.factor),
        };
      }
      // Isi bawaan kg/liter tidak berlaku lagi untuk satuan seperti bungkus.
      const hadStandard = standardUnitContent(current.purchaseUnit) !== null;
      return {
        ...current,
        purchaseUnit,
        conversionFactor: hadStandard ? "" : current.conversionFactor,
      };
    });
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

    const payload = {
      name: form.name,
      category: form.category,
      usedIn: form.usedIn,
      businessUnitId: form.businessUnitId || null,
      purchaseUnit: form.purchaseUnit,
      usageUnit: form.usageUnit,
      conversionFactor: form.conversionFactor.trim()
        ? Number(form.conversionFactor)
        : null,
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
      toast.success("Data barang diperbarui.");
    } else {
      setMaterials((current) => sortMaterials([...current, saved]));
      toast.success("Barang baru ditambahkan.");
    }
    setModalOpen(false);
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
            Data master
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Data barang
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Daftar semua barang belanjaan beserta satuan, isi, dan bagian yang
            memakainya.
          </p>
        </div>
        {canEditMaster ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setUnitsOpen(true)}
              className="min-h-11 w-fit text-sm sm:min-h-9"
            >
              Kelola satuan
            </Button>
            <Button
              size="sm"
              onClick={openCreate}
              className="min-h-11 w-fit text-sm sm:min-h-9"
            >
              <CirclePlus className="size-4" />
              Tambah barang
            </Button>
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
        <StatCard
          label="Barang aktif"
          value={activeCount}
          hint={`${materials.length} barang terdaftar`}
          icon={<Boxes className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Perlu dilengkapi"
          value={incompleteCount}
          hint="Satuan atau isi belum diketahui"
          icon={<Pencil className="size-4" />}
          accent="sun"
        />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-2.5 border-b border-line/80 p-3.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:p-4">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari barang..."
              className="min-h-11 rounded-lg pl-9 text-base sm:min-h-10 sm:text-sm"
              aria-label="Cari barang"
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
              className="min-h-10 w-[170px] rounded-lg text-xs"
              aria-label="Filter kategori"
            >
              <option value="ALL">Semua kategori</option>
              {RAW_MATERIAL_CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {rawMaterialCategoryLabel(category)}
                </option>
              ))}
            </Select>
            <Select
              value={usedInFilter}
              onChange={(event) => setUsedInFilter(event.target.value)}
              className="min-h-10 w-[170px] rounded-lg text-xs"
              aria-label="Filter dipakai di"
            >
              <option value="ALL">Semua pemakai</option>
              <option value="KITCHEN">Dipakai dapur</option>
              <option value="OUTLET">Dipakai outlet</option>
            </Select>
            <button
              type="button"
              onClick={() => setIncompleteOnly((current) => !current)}
              aria-pressed={incompleteOnly}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition",
                incompleteOnly
                  ? "border-[#e9c98f] bg-sun-soft text-[#8a6107]"
                  : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
              )}
            >
              <Pencil className="size-3.5" />
              Perlu dilengkapi
            </button>
          </div>
        </div>

        {filtered.length > 0 ? (
          <Table className="min-w-[620px] text-sm">
            <TableHeader>
              <TableRow className="bg-[#fffaf3] hover:bg-[#fffaf3]">
                <TableHead className="px-4 py-3">Nama barang</TableHead>
                <TableHead className="px-3 py-3">Kategori</TableHead>
                <TableHead className="px-3 py-3">Dipakai di</TableHead>
                <TableHead className="px-3 py-3">Satuan & isi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((material) => (
                <TableRow
                  key={material.id}
                  className={cn(!material.isActive && "opacity-60")}
                >
                  <TableCell className="px-4 py-3">
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold text-ink">
                        {material.name}
                      </span>
                      {material.businessUnitName || !material.isActive ? (
                        <div className="flex flex-wrap gap-1">
                          {material.businessUnitName ? (
                            <Badge
                              tone="brand"
                              className="px-1.5 py-0.5 text-xs"
                            >
                              <Building2 className="size-3" />
                              {material.businessUnitName}
                            </Badge>
                          ) : null}
                          {!material.isActive ? (
                            <Badge
                              tone="danger"
                              className="px-1.5 py-0.5 text-xs"
                            >
                              Nonaktif
                            </Badge>
                          ) : null}
                        </div>
                      ) : null}
                      {canEditMaster ? (
                        <button
                          type="button"
                          onClick={() => openEdit(material)}
                          className={cn(
                            "inline-flex min-h-9 w-fit items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition",
                            material.isComplete
                              ? "border-line text-muted-foreground hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink"
                              : "border-brand/40 text-brand hover:bg-[#fffaf3]",
                          )}
                        >
                          <Pencil className="size-3.5" />
                          {material.isComplete ? "Edit" : "Lengkapi"}
                        </button>
                      ) : null}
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
                  <TableCell className="px-3 py-3 text-ink">
                    {RAW_MATERIAL_USED_IN_LABELS[material.usedIn]}
                  </TableCell>
                  <TableCell className="px-3 py-3">
                    {material.isComplete && isWeighedOnPurchase(material) ? (
                      <span className="text-ink">Ditimbang saat beli (gram)</span>
                    ) : material.isComplete ? (
                      <span className="text-ink">
                        1 {material.purchaseUnit} ={" "}
                        {formatNumber(material.conversionFactor)}{" "}
                        {material.usageUnit}
                      </span>
                    ) : (
                      <div className="flex flex-col items-start gap-1">
                        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                          Perlu dilengkapi
                        </Badge>
                        {material.purchaseUnit ? (
                          <span className="text-xs text-muted-foreground">
                            Beli per {material.purchaseUnit}
                          </span>
                        ) : null}
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Boxes className="size-5" />}
              title="Tidak ada barang ditemukan"
              description={
                materials.length === 0
                  ? "Tambahkan barang pertama agar belanja dan produksi bisa dicatat."
                  : "Coba ubah unit usaha, kategori, pemakai, atau kata kunci."
              }
              action={
                materials.length === 0 && canEditMaster ? (
                  <Button
                    size="sm"
                    onClick={openCreate}
                    className="min-h-11 text-sm sm:min-h-9"
                  >
                    <CirclePlus className="size-3.5" />
                    Tambah barang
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
          Barang bertanda <strong>Perlu dilengkapi</strong> belum bisa
          dibelanjakan. Isi satuan dan isinya lebih dulu.
        </p>
      </div>

      <UnitManagerModal
        open={unitsOpen}
        onClose={() => setUnitsOpen(false)}
        units={units}
        onChange={setUnits}
      />

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit data barang" : "Tambah barang"}
        description={
          editing
            ? "Lengkapi atau perbarui kategori, pemakai, satuan, dan isi."
            : "Satuan dan isi boleh dikosongkan dulu, lalu dilengkapi nanti."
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
              {editing ? "Simpan" : "Tambah barang"}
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
            label="Nama barang"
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

          <div className="grid gap-3 sm:grid-cols-3">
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
              label="Dipakai di"
              htmlFor="raw-material-used-in"
              required
              error={fields.usedIn}
            >
              <Select
                id="raw-material-used-in"
                value={form.usedIn}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    usedIn: event.target.value as RawMaterialUsedIn,
                  }))
                }
              >
                {RAW_MATERIAL_USED_IN.map((usedIn) => (
                  <option key={usedIn} value={usedIn}>
                    {RAW_MATERIAL_USED_IN_LABELS[usedIn]}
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

          <Field
            label="Isi per satuan beli"
            htmlFor="raw-material-content-mode"
            hint={
              form.weighed
                ? "Untuk barang yang beratnya selalu berbeda, mis. bawang daun per ikat."
                : "Untuk barang yang isinya selalu sama, mis. garam 1 bungkus 250 gram."
            }
          >
            <Select
              id="raw-material-content-mode"
              value={form.weighed ? "WEIGHED" : "FIXED"}
              onChange={(event) =>
                chooseContentMode(event.target.value === "WEIGHED")
              }
            >
              <option value="FIXED">Isi tetap</option>
              <option value="WEIGHED">Ditimbang saat beli</option>
            </Select>
          </Field>

          {form.weighed ? (
            <p className="rounded-lg bg-[#fffaf3] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
              <strong className="text-ink">Stok dihitung per gram. </strong>
              Saat belanja, isi berat hasil timbangan dan total harganya. Satuan
              terkunci setelah barang punya riwayat stok.
            </p>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field
                  label="Beli per"
                  htmlFor="raw-material-purchase-unit"
                  error={fields.purchaseUnit}
                >
                  <Select
                    id="raw-material-purchase-unit"
                    value={form.purchaseUnit}
                    onChange={(event) => choosePurchaseUnit(event.target.value)}
                  >
                    <option value="">Belum tahu</option>
                    {unitOptions(form.purchaseUnit).map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Dihitung per"
                  htmlFor="raw-material-usage-unit"
                  error={fields.usageUnit}
                >
                  <Select
                    id="raw-material-usage-unit"
                    value={form.usageUnit}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        usageUnit: event.target.value,
                      }))
                    }
                  >
                    <option value="">Belum tahu</option>
                    {unitOptions(form.usageUnit).map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Isi"
                  htmlFor="raw-material-conversion"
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
                    placeholder="mis. 250"
                  />
                </Field>
              </div>

              <p className="rounded-lg bg-[#fffaf3] px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                {conversionPreview ? (
                  <strong className="text-ink">{conversionPreview}. </strong>
                ) : (
                  "Contoh: garam dibeli per bungkus, dihitung per gram, isi 250. Kosongkan bila belum tahu. "
                )}
                Satuan dan isi terkunci setelah barang punya riwayat stok.
              </p>
            </>
          )}

          {editing ? (
            <div className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <div>
                <p className="text-sm font-semibold text-ink">Barang aktif</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Barang nonaktif tidak muncul di pilihan adonan & belanja.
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
