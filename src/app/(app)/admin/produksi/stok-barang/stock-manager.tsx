"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Boxes, CircleAlert, ClipboardList, Coins, Search, Settings2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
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
  STOCK_LOCATIONS,
  STOCK_LOCATION_LABELS,
  type RawMaterialCategory,
  type StockLocation,
  countedStockText,
  formatPackQty,
  formatUnitCostCents,
  inventoryValueCents,
  isLowStock,
  parseCountedStock,
  parseRupiahToCents,
  rawMaterialCategoryLabel,
  unitContentLabel,
} from "@/lib/inventory";
import type { RawMaterialRow } from "@/queries/raw-materials";

type AdjustResponse = {
  rawMaterial: {
    id: string;
    stockQty: number;
    kitchenStockQty: number;
    minStockQty: number;
    avgUnitCostCents: number;
  };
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

function stockAt(material: RawMaterialRow, location: StockLocation) {
  return location === "KITCHEN" ? material.kitchenStockQty : material.stockQty;
}

type PackQty = { packs: string; loose: string };

function parsePackQty(material: RawMaterialRow, value: PackQty) {
  return parseCountedStock(value.packs, value.loose, material.conversionFactor);
}

function packQtyError(material: RawMaterialRow) {
  return unitContentLabel(material)
    ? `Isi angka yang benar. Pecahan memakai koma, dan yang tidak utuh ditulis di Sisa ${material.usageUnit}.`
    : "Isi angka yang benar.";
}

/** Isian satuan beli utuh + sisa eceran, dengan totalnya dalam satuan hitung. */
function PackQtyFields({
  id,
  label,
  material,
  value,
  onChange,
  error,
  autoFocus,
}: {
  id: string;
  label: string;
  material: RawMaterialRow;
  value: PackQty;
  onChange: (value: PackQty) => void;
  error?: string;
  autoFocus?: boolean;
}) {
  const content = unitContentLabel(material);
  const total = parsePackQty(material, value);
  return (
    <div className="space-y-2">
      <div className={cn("grid items-end gap-3", content && "grid-cols-2")}>
        <Field
          label={`${label} ${material.purchaseUnit}`}
          htmlFor={`${id}-qty`}
          required
        >
          <Input
            id={`${id}-qty`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            value={value.packs}
            onChange={(event) => onChange({ ...value, packs: event.target.value })}
            autoFocus={autoFocus}
          />
        </Field>
        {content ? (
          <Field label={`Sisa ${material.usageUnit}`} htmlFor={`${id}-loose`}>
            <Input
              id={`${id}-loose`}
              inputMode="numeric"
              autoComplete="off"
              placeholder="0"
              value={value.loose}
              onChange={(event) =>
                onChange({ ...value, loose: event.target.value })
              }
            />
          </Field>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-xs text-berry">
          {error}
        </p>
      ) : content ? (
        <p className="text-sm text-muted-foreground">
          {content}
          {total === null ? null : (
            <>
              {" · total "}
              <span className="font-bold text-ink">
                {formatNumber(total)} {material.usageUnit}
              </span>
            </>
          )}
        </p>
      ) : null}
    </div>
  );
}

/** Stok dalam satuan beli; jumlah satuan hitungnya kecil di bawahnya. */
function StockQty({ material, qty }: { material: RawMaterialRow; qty: number }) {
  return (
    <span className="block">
      {formatPackQty(qty, material)}
      {material.conversionFactor > 1 && qty !== 0 ? (
        <span className="block text-xs font-normal text-muted-foreground">
          {formatNumber(qty)} {material.usageUnit}
        </span>
      ) : null}
    </span>
  );
}

function countedText(material: RawMaterialRow, location: StockLocation) {
  return countedStockText(stockAt(material, location), material.conversionFactor);
}

function totalStock(material: RawMaterialRow) {
  return material.stockQty + material.kitchenStockQty;
}

function centsToInput(cents: number) {
  const value = cents / 100;
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace(".", ",");
}

/**
 * Jumlah, nilai, dan stock opname barang belanjaan. Nama, satuan, dan isi
 * barang dikelola di Data barang.
 */
export function StockManager({
  initialMaterials,
  canManage,
}: {
  initialMaterials: RawMaterialRow[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [materials, setMaterials] = useState(initialMaterials);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [usedInFilter, setUsedInFilter] = useState("ALL");
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [minusOnly, setMinusOnly] = useState(false);

  const [adjusting, setAdjusting] = useState<RawMaterialRow | null>(null);
  const [adjustLocation, setAdjustLocation] =
    useState<StockLocation>("WAREHOUSE");
  /** Hitungan fisik: satuan beli utuh + sisa eceran dari yang sudah dibuka. */
  const [adjustQty, setAdjustQty] = useState<PackQty>({ packs: "", loose: "" });
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustFields, setAdjustFields] = useState<Record<string, string>>({});
  const [adjustError, setAdjustError] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [setting, setSetting] = useState<RawMaterialRow | null>(null);
  const [minStock, setMinStock] = useState<PackQty>({ packs: "", loose: "" });
  const [unitCost, setUnitCost] = useState("");
  const [settingFields, setSettingFields] = useState<Record<string, string>>({});
  const [settingError, setSettingError] = useState<string | null>(null);
  const [settingSaving, setSettingSaving] = useState(false);

  // Barang nonaktif tetap tampil selama stoknya masih ada.
  const stocked = materials.filter(
    (material) =>
      material.isActive ||
      material.stockQty !== 0 ||
      material.kitchenStockQty !== 0,
  );
  const incompleteCount = materials.filter(
    (material) => material.isActive && !material.isComplete,
  ).length;
  const isLow = (material: RawMaterialRow) =>
    material.isActive &&
    material.isComplete &&
    isLowStock(material.stockQty, material.minStockQty);
  const lowStockCount = stocked.filter(isLow).length;
  const minusCount = stocked.filter((material) => material.stockQty < 0).length;
  // Setelah barang minus terakhir dihitung, daftar kembali tampil semua.
  const showMinusOnly = minusOnly && minusCount > 0;
  const inventoryValue = stocked.reduce(
    (total, material) =>
      total + inventoryValueCents(totalStock(material), material.avgUnitCostCents),
    0,
  );

  const query = search.trim().toLowerCase();
  const filtered = stocked.filter(
    (material) =>
      (categoryFilter === "ALL" || material.category === categoryFilter) &&
      // Barang untuk keduanya tetap muncul saat memfilter dapur atau outlet.
      (usedInFilter === "ALL" ||
        material.usedIn === usedInFilter ||
        material.usedIn === "BOTH") &&
      (!lowStockOnly || isLow(material)) &&
      (!showMinusOnly || material.stockQty < 0) &&
      (!query || material.name.toLowerCase().includes(query)),
  );

  function openSetting(material: RawMaterialRow) {
    setSetting(material);
    setMinStock(
      countedStockText(material.minStockQty, material.conversionFactor),
    );
    setUnitCost(centsToInput(material.avgUnitCostCents));
    setSettingFields({});
    setSettingError(null);
  }

  async function submitSetting(event: React.FormEvent) {
    event.preventDefault();
    if (!setting) return;
    setSettingError(null);
    setSettingFields({});
    // Dikosongkan berarti tanpa batas minimum.
    const minStockQty =
      minStock.packs.trim() || minStock.loose.trim()
        ? parsePackQty(setting, minStock)
        : 0;
    if (minStockQty === null) {
      setSettingFields({ minStockQty: packQtyError(setting) });
      return;
    }
    setSettingSaving(true);
    const result = await apiRequest<AdjustResponse>(
      `/api/admin/raw-materials/${setting.id}/stock-settings`,
      {
        method: "PATCH",
        json: {
          minStockQty,
          avgUnitCostCents: parseRupiahToCents(unitCost),
        },
      },
    );
    setSettingSaving(false);
    if (!result.ok) {
      setSettingError(result.error);
      setSettingFields(result.fields ?? {});
      return;
    }
    const saved = result.data.rawMaterial;
    setMaterials((current) =>
      current.map((material) =>
        material.id === saved.id
          ? {
              ...material,
              minStockQty: saved.minStockQty,
              avgUnitCostCents: saved.avgUnitCostCents,
            }
          : material,
      ),
    );
    toast.success("Pengaturan stok disimpan.");
    setSetting(null);
    router.refresh();
  }

  function openAdjust(material: RawMaterialRow) {
    setAdjusting(material);
    setAdjustLocation("WAREHOUSE");
    setAdjustQty(countedText(material, "WAREHOUSE"));
    setAdjustReason("Hitung stok fisik");
    setAdjustFields({});
    setAdjustError(null);
  }

  async function submitAdjust(event: React.FormEvent) {
    event.preventDefault();
    if (!adjusting) return;
    setAdjustError(null);
    setAdjustFields({});
    const newStockQty = parsePackQty(adjusting, adjustQty);
    if (newStockQty === null) {
      setAdjustFields({ newStockQty: packQtyError(adjusting) });
      return;
    }
    setAdjustSaving(true);
    const result = await apiRequest<AdjustResponse>(
      `/api/admin/raw-materials/${adjusting.id}/adjust`,
      {
        method: "POST",
        json: {
          location: adjustLocation,
          newStockQty,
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
              kitchenStockQty: saved.kitchenStockQty,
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

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Gudang"
        title="Stok barang"
        description="Sisa barang di gudang dan di dapur. Belanja masuk gudang, lalu dapur mengambilnya lewat permintaan barang."
      />

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3">
        <StatCard
          label="Stok menipis"
          value={lowStockCount}
          hint="Stok gudang ≤ batas minimum"
          icon={<CircleAlert className="size-4" />}
          accent="sun"
        />
        <StatCard
          label="Nilai persediaan"
          value={formatRupiah(Math.round(inventoryValue / 100))}
          hint="Stok gudang dan dapur × harga rata-rata"
          icon={<Coins className="size-4" />}
          accent="leaf"
        />
      </div>

      {incompleteCount > 0 ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#e9c98f] bg-sun-soft px-4 py-3">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#8a6107]" />
          <p className="text-sm leading-relaxed text-[#8a6107]">
            {incompleteCount} barang belum bisa diisi stoknya karena satuan atau
            isinya belum lengkap.{" "}
            <Link
              href="/admin/produksi/bahan-baku"
              className="font-semibold underline"
            >
              Lengkapi di Data barang
            </Link>
          </p>
        </div>
      ) : null}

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
            {minusCount > 0 ? (
              <button
                type="button"
                onClick={() => setMinusOnly((current) => !current)}
                aria-pressed={minusOnly}
                className={cn(
                  "inline-flex min-h-10 items-center rounded-lg border px-3 text-xs font-semibold transition",
                  minusOnly
                    ? "border-berry/30 bg-berry-soft text-berry"
                    : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
                )}
              >
                Minus ({minusCount})
              </button>
            ) : null}
          </div>
        </div>

        {filtered.length > 0 ? (
          <Table className="min-w-[760px] text-sm">
            <TableHeader>
              <TableRow className="bg-[#fffaf3] hover:bg-[#fffaf3]">
                <TableHead className="px-4 py-3">Nama barang</TableHead>
                <TableHead className="px-3 py-3">Di gudang</TableHead>
                <TableHead className="px-3 py-3">Di dapur</TableHead>
                <TableHead className="px-3 py-3">Harga rata-rata</TableHead>
                <TableHead className="px-3 py-3 text-right">Nilai stok</TableHead>
                {canManage ? (
                  <TableHead className="px-4 py-3 text-right">Aksi</TableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((material) => {
                const low = isLow(material);
                const empty = material.stockQty <= 0;
                const ready = material.isComplete;
                return (
                  <TableRow key={material.id}>
                    <TableCell className="px-4 py-3">
                      <div className="flex flex-col items-start gap-1">
                        <span className="font-semibold text-ink">
                          {material.name}
                        </span>
                        {ready && unitContentLabel(material) ? (
                          <span className="text-xs text-muted-foreground">
                            {unitContentLabel(material)}
                          </span>
                        ) : null}
                        <Badge
                          tone={CATEGORY_TONE[material.category]}
                          className="px-2 py-0.5 text-xs"
                        >
                          {rawMaterialCategoryLabel(material.category)}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3">
                      <div className="flex flex-col items-start gap-0.5">
                        <span className="font-semibold text-ink">
                          {ready ? (
                            <StockQty material={material} qty={material.stockQty} />
                          ) : (
                            "—"
                          )}
                        </span>
                        {ready && material.minStockQty > 0 ? (
                          <span className="text-xs text-muted-foreground">
                            Min. {formatPackQty(material.minStockQty, material)}
                          </span>
                        ) : null}
                        {ready ? null : (
                          <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                            Data belum lengkap
                          </Badge>
                        )}
                        {low ? (
                          <Badge
                            tone={empty ? "danger" : "warning"}
                            className="px-1.5 py-0.5 text-xs"
                          >
                            {material.stockQty < 0
                              ? "Minus, perlu dihitung"
                              : empty
                                ? "Stok habis"
                                : "Stok menipis"}
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="px-3 py-3 text-ink">
                      {ready ? (
                        <StockQty
                          material={material}
                          qty={material.kitchenStockQty}
                        />
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-ink">
                      {ready
                        ? `${formatUnitCostCents(material.avgUnitCostCents)} / ${material.usageUnit}`
                        : "—"}
                    </TableCell>
                    <TableCell className="px-3 py-3 text-right font-semibold text-ink">
                      {formatRupiah(
                        Math.round(
                          inventoryValueCents(
                            totalStock(material),
                            material.avgUnitCostCents,
                          ) / 100,
                        ),
                      )}
                    </TableCell>
                    {canManage ? (
                      <TableCell className="px-4 py-3 text-right">
                        {ready ? (
                          <div className="flex justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openAdjust(material)}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink"
                            >
                              <ClipboardList className="size-3.5" />
                              Stock opname
                            </button>
                            <button
                              type="button"
                              onClick={() => openSetting(material)}
                              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:bg-[#fffaf3] hover:text-ink"
                            >
                              <Settings2 className="size-3.5" />
                              Atur
                            </button>
                          </div>
                        ) : null}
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
              title="Tidak ada stok barang"
              description={
                stocked.length === 0
                  ? "Daftarkan barang dulu di menu Data barang."
                  : "Coba ubah kategori, pemakai, atau kata kunci."
              }
            />
          </div>
        )}
      </section>

      <Modal
        open={Boolean(setting)}
        onClose={() => {
          if (!settingSaving) setSetting(null);
        }}
        title="Atur stok"
        description={setting?.name}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setSetting(null)}
              disabled={settingSaving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="stock-setting-form"
              className="flex-1"
              loading={settingSaving}
            >
              Simpan
            </Button>
          </div>
        }
      >
        {setting ? (
          <form
            id="stock-setting-form"
            onSubmit={submitSetting}
            className="space-y-3.5"
          >
            <PackQtyFields
              id="stock-setting-min"
              label="Minimum"
              material={setting}
              value={minStock}
              onChange={(value) => {
                setMinStock(value);
                setSettingFields({});
              }}
              error={settingFields.minStockQty}
            />
            <p className="text-xs text-muted-foreground">
              Barang ditandai menipis saat stok gudangnya mencapai angka ini.
            </p>
            <Field
              label={`Harga rata-rata per ${setting.usageUnit} (Rp)`}
              htmlFor="stock-setting-cost"
              error={settingFields.avgUnitCostCents}
              hint="Dihitung otomatis dari belanja. Isi manual hanya untuk stok awal atau koreksi."
            >
              <Input
                id="stock-setting-cost"
                inputMode="decimal"
                value={unitCost}
                onChange={(event) => setUnitCost(event.target.value)}
              />
            </Field>
            {settingError ? (
              <p className="rounded-xl bg-berry-soft px-3 py-2.5 text-xs text-berry">
                {settingError}
              </p>
            ) : null}
          </form>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(adjusting)}
        onClose={() => {
          if (!adjustSaving) setAdjusting(null);
        }}
        title="Stock opname"
        description={
          adjusting
            ? `Sesuaikan stok fisik ${adjusting.name} dengan hasil hitung.`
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
            <Field label="Yang dihitung" htmlFor="raw-material-adjust-location">
              <Select
                id="raw-material-adjust-location"
                value={adjustLocation}
                onChange={(event) => {
                  const location = event.target.value as StockLocation;
                  setAdjustLocation(location);
                  setAdjustQty(countedText(adjusting, location));
                }}
              >
                {STOCK_LOCATIONS.map((location) => (
                  <option key={location} value={location}>
                    Stok {STOCK_LOCATION_LABELS[location].toLowerCase()}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <p className="text-xs font-semibold text-muted-foreground">
                Stok {STOCK_LOCATION_LABELS[adjustLocation].toLowerCase()} di
                sistem
              </p>
              <div className="mt-1 text-base font-bold text-ink">
                <StockQty
                  material={adjusting}
                  qty={stockAt(adjusting, adjustLocation)}
                />
              </div>
            </div>

            <PackQtyFields
              id="raw-material-adjust"
              label="Jumlah"
              material={adjusting}
              value={adjustQty}
              onChange={(value) => {
                setAdjustQty(value);
                setAdjustFields({});
              }}
              error={adjustFields.newStockQty}
              autoFocus
            />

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
