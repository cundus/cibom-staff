"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  CircleAlert,
  CirclePlus,
  Factory,
  Info,
  PackageCheck,
  PackageOpen,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatNumber, formatRupiah } from "@/lib/format";
import { scaleRecipeItemsForQty } from "@/lib/inventory";
import type { BusinessUnitOption } from "@/queries/business-units";
import type { ProductionOverview } from "@/queries/production";
import type {
  KitchenStockRow,
  ProductionBatchList,
  ProductionBatchRow,
  ProductionFormMaterial,
  ProductionFormProduct,
} from "@/queries/production-batches";

type TodaySummary = {
  producedQty: number;
  rejectedQty: number;
  batchCount: number;
};

type MaterialForm = {
  rawMaterialId: string;
  qtyUsed: string;
};

type CreateBatchResponse = {
  batch: ProductionBatchRow;
};

function materialFormFromRecipe(
  product: ProductionFormProduct | undefined,
  targetQty: number,
): MaterialForm[] {
  if (!product?.recipe) return [];
  return scaleRecipeItemsForQty(
    product.recipe.items,
    product.recipe.batchYield,
    targetQty,
  ).map((item) => ({
    rawMaterialId: item.rawMaterialId,
    qtyUsed: String(item.qtyRequired),
  }));
}

export function ProductionWorkspace({
  overview,
  initialBatches,
  initialKitchenStock,
  initialTodaySummary,
  formOptions,
  businessUnits,
  canOperate,
  canViewCosts,
  today,
  defaultFrom,
}: {
  overview: ProductionOverview;
  initialBatches: ProductionBatchList;
  initialKitchenStock: KitchenStockRow[];
  initialTodaySummary: TodaySummary;
  formOptions: {
    products: ProductionFormProduct[];
    materials: ProductionFormMaterial[];
  };
  businessUnits: BusinessUnitOption[];
  canOperate: boolean;
  canViewCosts: boolean;
  today: string;
  defaultFrom: string;
}) {
  const router = useRouter();

  const [list, setList] = useState(initialBatches);
  const kitchenStock = initialKitchenStock;
  const todaySummary = initialTodaySummary;
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<ProductionBatchRow | null>(null);

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [productId, setProductId] = useState("");
  const [productionDate, setProductionDate] = useState(today);
  const [qtyProduced, setQtyProduced] = useState("1");
  const [qtyRejected, setQtyRejected] = useState("0");
  const [note, setNote] = useState("");
  const [manualMaterials, setManualMaterials] = useState<MaterialForm[] | null>(
    null,
  );

  const firstLoad = useRef(true);

  const productById = useMemo(
    () => new Map(formOptions.products.map((product) => [product.id, product])),
    [formOptions.products],
  );
  const materialById = useMemo(
    () =>
      new Map(formOptions.materials.map((material) => [material.id, material])),
    [formOptions.materials],
  );
  const selectedProduct = productById.get(productId);

  const targetQty = (Number(qtyProduced) || 0) + (Number(qtyRejected) || 0);
  const totalKitchenStock = kitchenStock.reduce(
    (total, row) => total + row.totalQty,
    0,
  );

  // Saran bahan mengikuti resep & target qty; begitu user mengubah manual,
  // nilai manual dipakai sampai direset.
  const materials = useMemo(
    () =>
      manualMaterials ?? materialFormFromRecipe(selectedProduct, targetQty),
    [manualMaterials, selectedProduct, targetQty],
  );

  useEffect(() => {
    if (firstLoad.current) {
      firstLoad.current = false;
      return;
    }

    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);

      const params = new URLSearchParams({
        from,
        to,
        page: String(page),
        pageSize: "20",
      });
      if (unitFilter !== "ALL") params.set("businessUnitId", unitFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);

      const result = await apiRequest<ProductionBatchList>(
        `/api/production/batches?${params.toString()}`,
      );
      if (cancelled) return;

      setLoading(false);
      if (!result.ok) {
        setLoadError(result.error);
        return;
      }
      setList(result.data);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [from, to, unitFilter, statusFilter, page, reloadToken]);

  function refresh() {
    setReloadToken((token) => token + 1);
    router.refresh();
  }

  function resetFilters() {
    setFrom(defaultFrom);
    setTo(today);
    setUnitFilter("ALL");
    setStatusFilter("ALL");
    setPage(1);
  }

  function openCreate() {
    setProductId("");
    setProductionDate(today);
    setQtyProduced("1");
    setQtyRejected("0");
    setNote("");
    setManualMaterials(null);
    setFields({});
    setFormError(null);
    setOpen(true);
  }

  function chooseProduct(id: string) {
    setProductId(id);
    setManualMaterials(null);
    setFields({});
    setFormError(null);
  }

  function patchMaterial(rawMaterialId: string, qtyUsed: string) {
    setManualMaterials((current) =>
      (current ?? materialFormFromRecipe(selectedProduct, targetQty)).map(
        (item) =>
          item.rawMaterialId === rawMaterialId ? { ...item, qtyUsed } : item,
      ),
    );
  }

  function resetMaterialsToRecipe() {
    setManualMaterials(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    setFormError(null);
    setFields({});

    const good = Number(qtyProduced);
    const rejected = Number(qtyRejected);
    if (!productId) {
      setFormError("Pilih produk yang diproduksi.");
      return;
    }
    if (!Number.isInteger(good) || good < 1) {
      setFormError("Jumlah jadi harus bilangan bulat minimal 1.");
      return;
    }
    if (!Number.isInteger(rejected) || rejected < 0) {
      setFormError("Jumlah gagal harus bilangan bulat minimal 0.");
      return;
    }

    if (selectedProduct?.recipe) {
      if (materials.length === 0) {
        setFormError(
          "Produk ini punya resep. Isi pemakaian bahan atau tekan Reset sesuai resep.",
        );
        return;
      }
      const invalid = materials.find(
        (item) =>
          !Number.isInteger(Number(item.qtyUsed)) || Number(item.qtyUsed) < 1,
      );
      if (invalid) {
        setFormError("Pemakaian setiap bahan minimal 1 satuan pakai.");
        return;
      }
      const shortage = materials.find((item) => {
        const material = materialById.get(item.rawMaterialId);
        return material ? Number(item.qtyUsed) > material.stockQty : false;
      });
      if (shortage) {
        const material = materialById.get(shortage.rawMaterialId);
        setFormError(
          `Stok ${material?.name ?? "bahan"} tidak cukup. Kurangi pemakaian atau catat belanja bahan terlebih dahulu.`,
        );
        return;
      }
    }

    setSaving(true);
    const result = await apiRequest<CreateBatchResponse>(
      "/api/production/batches",
      {
        method: "POST",
        json: {
          productId,
          productionDate,
          qtyProduced: good,
          qtyRejected: rejected,
          note: note.trim() || undefined,
          materials: selectedProduct?.recipe
            ? materials.map((item) => ({
                rawMaterialId: item.rawMaterialId,
                qtyUsed: Number(item.qtyUsed),
              }))
            : [],
        },
      },
    );
    setSaving(false);

    if (!result.ok) {
      setFormError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success("Batch produksi berhasil dicatat.");
    setOpen(false);
    setPage(1);
    refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <Factory className="size-3.5" />
            Produksi
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Ruang produksi
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Catat hasil produksi harian, pantau stok siap kirim di dapur, dan
            lihat acuan penjualan sebagai target produksi.
          </p>
        </div>
        {canOperate ? (
          <Button
            size="sm"
            onClick={openCreate}
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <CirclePlus className="size-4" />
            Catat Produksi Harian
          </Button>
        ) : null}
      </div>

      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Produksi hari ini"
          value={`${formatNumber(todaySummary.producedQty)} pcs`}
          icon={<Factory className="size-4" />}
          accent="brand"
          hint={`${formatNumber(todaySummary.batchCount)} batch layak jual tercatat hari ini.`}
        />
        <StatCard
          label="Reject hari ini"
          value={`${formatNumber(todaySummary.rejectedQty)} pcs`}
          icon={<TriangleAlert className="size-4" />}
          accent="sun"
          hint="Gagal/rusak di dapur; biaya bahan tetap dibebankan ke produk layak jual."
        />
        <StatCard
          label="Stok siap kirim dapur"
          value={`${formatNumber(totalKitchenStock)} pcs`}
          icon={<PackageCheck className="size-4" />}
          accent="leaf"
          hint={`${formatNumber(kitchenStock.length)} produk siap didistribusikan ke cabang.`}
        />
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Stok siap kirim dapur
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Gabungan hasil produksi dan retur cabang yang masih tersisa.
            </p>
          </div>
          <Link
            href="/admin/produksi/stok"
            className="shrink-0 text-xs font-semibold text-brand hover:underline"
          >
            Lihat stok dagangan
          </Link>
        </div>

        {kitchenStock.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<PackageOpen className="size-5" />}
              title="Belum ada stok siap kirim"
              description="Catat produksi harian untuk menambah stok produk jadi di dapur."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {kitchenStock.map((row) => (
              <li
                key={row.productId}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {row.productName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {row.businessUnitName ?? "Umum"} · produksi{" "}
                    {formatNumber(row.productionQty)} · retur{" "}
                    {formatNumber(row.returnQty)}
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-leaf-soft px-2.5 py-1 text-xs font-bold text-leaf">
                  {formatNumber(row.totalQty)} pcs
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card p-3.5 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="batch-from"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Dari tanggal
              </label>
              <Input
                id="batch-from"
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="batch-to"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Sampai tanggal
              </label>
              <Input
                id="batch-to"
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              />
            </div>
            <div>
              <label
                htmlFor="batch-unit"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Unit usaha
              </label>
              <Select
                id="batch-unit"
                value={unitFilter}
                onChange={(event) => {
                  setUnitFilter(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              >
                <option value="ALL">Semua unit</option>
                {businessUnits.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label
                htmlFor="batch-status"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Status
              </label>
              <Select
                id="batch-status"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              >
                <option value="ALL">Semua status</option>
                <option value="ACTIVE">Aktif</option>
                <option value="VOID">Dibatalkan</option>
              </Select>
            </div>
          </div>
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex min-h-10 w-fit items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c5b4] hover:text-ink"
          >
            <RotateCcw className="size-3.5" />
            Reset filter
          </button>
        </div>
      </section>

      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Riwayat batch produksi
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatNumber(list.total)} batch pada filter ini.
            </p>
          </div>
          <Badge tone="neutral">
            {formatNumber(list.summary.producedQty)} pcs layak jual
          </Badge>
        </div>

        {loading ? (
          <p className="px-4 py-6 text-sm text-muted-foreground sm:px-5">
            Memuat riwayat produksi...
          </p>
        ) : loadError ? (
          <div className="px-4 py-6 sm:px-5">
            <p className="text-sm font-semibold text-berry">{loadError}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              onClick={refresh}
            >
              Coba lagi
            </Button>
          </div>
        ) : list.rows.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Factory className="size-5" />}
              title="Belum ada batch produksi"
              description="Catat produksi harian atau ubah rentang tanggal dan filter."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {list.rows.map((batch) => {
              const expanded = expandedId === batch.id;
              const canVoid =
                canOperate &&
                batch.status === "ACTIVE" &&
                batch.qtyRemaining === batch.qtyProduced;

              return (
                <li key={batch.id} className="px-4 py-3.5 sm:px-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-sm font-semibold text-ink">
                          {batch.productName}
                        </p>
                        <Badge
                          tone={batch.status === "ACTIVE" ? "success" : "danger"}
                          className="px-1.5 py-0.5 text-xs"
                        >
                          {batch.status === "ACTIVE" ? "Aktif" : "Dibatalkan"}
                        </Badge>
                        <Badge tone="outline" className="px-1.5 py-0.5 text-xs">
                          <Building2 className="size-3" />
                          {batch.businessUnitName ?? "Umum"}
                        </Badge>
                      </div>
                      <p className="font-mono text-xs text-muted-foreground">
                        {batch.batchCode} · {formatDate(batch.productionDate)} ·{" "}
                        {batch.createdByName ?? "Sistem"}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span>
                          Jadi{" "}
                          <strong className="text-ink">
                            {formatNumber(batch.qtyProduced)} pcs
                          </strong>
                        </span>
                        <span>
                          Reject{" "}
                          <strong className="text-ink">
                            {formatNumber(batch.qtyRejected)} pcs
                          </strong>
                        </span>
                        <span>
                          Sisa stok{" "}
                          <strong className="text-ink">
                            {formatNumber(batch.qtyRemaining)} pcs
                          </strong>
                        </span>
                        {batch.items.length > 0 ? (
                          <span>{formatNumber(batch.items.length)} bahan</span>
                        ) : null}
                      </div>
                      {batch.status === "VOID" ? (
                        <p className="text-xs leading-relaxed text-berry">
                          Dibatalkan oleh {batch.voidedByName ?? "Sistem"}:{" "}
                          {batch.voidReason}
                        </p>
                      ) : null}
                      {batch.note ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {batch.note}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2 sm:items-end">
                      {canViewCosts &&
                      batch.totalMaterialCost !== null &&
                      batch.unitHpp !== null ? (
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                          <div>
                            <p className="text-xs text-muted-foreground">
                              Biaya bahan
                            </p>
                            <p className="font-display font-bold text-ink">
                              {formatRupiah(batch.totalMaterialCost)}
                            </p>
                          </div>
                          <div>
                            <p className="text-xs text-muted-foreground">
                              HPP / unit
                            </p>
                            <p className="font-display font-bold text-ink">
                              {formatRupiah(batch.unitHpp)}
                            </p>
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap gap-1.5 sm:justify-end">
                        {batch.items.length > 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setExpandedId(expanded ? null : batch.id)
                            }
                          >
                            <ChevronDown
                              className={`size-4 transition ${expanded ? "rotate-180" : ""}`}
                            />
                            Rincian bahan
                          </Button>
                        ) : null}
                        {canVoid ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="text-berry hover:bg-berry-soft"
                            onClick={() => setVoiding(batch)}
                          >
                            <Trash2 className="size-4" />
                            Void
                          </Button>
                        ) : canOperate &&
                          batch.status === "ACTIVE" &&
                          batch.qtyRemaining < batch.qtyProduced ? (
                          <Badge tone="neutral" className="px-2 py-1 text-xs">
                            Sebagian sudah dikirim
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {expanded ? (
                    <div className="mt-3 overflow-x-auto border-t border-line/70 pt-2.5">
                      <table className="w-full min-w-[520px] text-sm">
                        <thead>
                          <tr className="text-left text-xs font-semibold text-muted-foreground">
                            <th className="pb-1.5 pr-3">Bahan</th>
                            <th className="pb-1.5 pr-3">Pemakaian</th>
                            {canViewCosts ? (
                              <>
                                <th className="pb-1.5 pr-3">Biaya rata-rata</th>
                                <th className="pb-1.5 text-right">Subtotal</th>
                              </>
                            ) : null}
                          </tr>
                        </thead>
                        <tbody>
                          {batch.items.map((item) => (
                            <tr key={item.id} className="border-t border-line/60">
                              <td className="py-1.5 pr-3 font-medium text-ink">
                                {item.rawMaterialName}
                              </td>
                              <td className="py-1.5 pr-3 text-muted-foreground">
                                {formatNumber(item.qtyUsed)} {item.usageUnit}
                              </td>
                              {canViewCosts ? (
                                <>
                                  <td className="py-1.5 pr-3 text-muted-foreground">
                                    {item.unitCostCents === null
                                      ? "—"
                                      : formatRupiah(
                                          Math.round(item.unitCostCents / 100),
                                        )}{" "}
                                    / {item.usageUnit}
                                  </td>
                                  <td className="py-1.5 text-right font-semibold text-ink">
                                    {item.totalCost === null
                                      ? "—"
                                      : formatRupiah(item.totalCost)}
                                  </td>
                                </>
                              ) : null}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}

        {list.pageCount > 1 ? (
          <div className="flex items-center justify-between border-t border-line/80 px-4 py-3 text-xs text-muted-foreground sm:px-5">
            <span>
              Halaman {list.page} dari {list.pageCount}
            </span>
            <div className="flex gap-1.5">
              <Button
                variant="secondary"
                size="xs"
                disabled={page <= 1 || loading}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
              >
                Sebelumnya
              </Button>
              <Button
                variant="secondary"
                size="xs"
                disabled={page >= list.pageCount || loading}
                onClick={() =>
                  setPage((current) => Math.min(list.pageCount, current + 1))
                }
              >
                Berikutnya
              </Button>
            </div>
          </div>
        ) : null}
      </section>

      <section className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line/80 px-4 py-3.5 sm:px-5">
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Acuan target produksi
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Produk terjual hari ini & 7 hari terakhir.
            </p>
          </div>
          <Badge tone="neutral">{overview.sold.length} produk</Badge>
        </div>

        {overview.sold.length === 0 ? (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<PackageCheck className="size-5" />}
              title="Belum ada penjualan"
              description="Jumlah produk terjual akan muncul setelah ada transaksi selesai."
            />
          </div>
        ) : (
          <ul className="divide-y divide-line/70">
            {overview.sold.map((row) => (
              <li
                key={row.key}
                className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-ink">
                    {row.productName}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {formatNumber(row.todayQty)} pcs hari ini
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-[#f5ede4] px-2.5 py-1 text-xs font-bold text-[#755f4f]">
                  {formatNumber(row.weekQty)} pcs / 7 hari
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <Info className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Stok produk jadi dilacak per batch (FIFO) dan HPP produk diperbarui
          dengan Moving Average. Batch yang stoknya sudah sebagian dikirim ke
          cabang tidak dapat dibatalkan.
        </p>
      </div>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Catat produksi harian"
        description="Satu batch untuk satu produk. Isi jumlah layak jual dan pemakaian bahan aktual."
        size="lg"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="production-batch-form"
              className="flex-1"
              loading={saving}
            >
              Simpan batch
            </Button>
          </div>
        }
      >
        <form
          id="production-batch-form"
          onSubmit={submit}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Produk"
              htmlFor="batch-product"
              required
              error={fields.productId}
            >
              <Select
                id="batch-product"
                value={productId}
                onChange={(event) => chooseProduct(event.target.value)}
              >
                <option value="">Pilih produk</option>
                {formOptions.products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                    {product.recipe ? "" : " (tanpa resep)"}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label="Tanggal produksi"
              htmlFor="batch-date"
              required
              error={fields.productionDate}
            >
              <Input
                id="batch-date"
                type="date"
                value={productionDate}
                onChange={(event) => setProductionDate(event.target.value)}
              />
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Jumlah jadi (layak jual)"
              htmlFor="batch-good"
              required
              error={fields.qtyProduced}
              hint="Tidak termasuk produk gagal/rusak."
            >
              <Input
                id="batch-good"
                type="number"
                inputMode="numeric"
                min={1}
                value={qtyProduced}
                onChange={(event) => setQtyProduced(event.target.value)}
              />
            </Field>
            <Field
              label="Jumlah gagal / reject"
              htmlFor="batch-reject"
              error={fields.qtyRejected}
              hint="Biaya bahan tetap dibebankan ke jumlah layak jual."
            >
              <Input
                id="batch-reject"
                type="number"
                inputMode="numeric"
                min={0}
                value={qtyRejected}
                onChange={(event) => setQtyRejected(event.target.value)}
              />
            </Field>
          </div>

          <Field label="Catatan" htmlFor="batch-note" optional error={fields.note}>
            <Textarea
              id="batch-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="mis. Produksi pagi, adonan lebih lembap"
              className="min-h-[64px]"
            />
          </Field>

          {productId ? (
            selectedProduct?.recipe ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      Pemakaian bahan
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Saran dari resep ({formatNumber(selectedProduct.recipe.batchYield)}{" "}
                      pcs/batch) untuk{" "}
                      {formatNumber(Math.max(targetQty, 0))} pcs; sesuaikan
                      dengan pemakaian aktual.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={resetMaterialsToRecipe}
                    className="shrink-0"
                  >
                    <RotateCcw className="size-3.5" />
                    Reset sesuai resep
                  </Button>
                </div>

                <div className="space-y-2">
                  {materials.map((item) => {
                    const material = materialById.get(item.rawMaterialId);
                    if (!material) return null;
                    const qty = Number(item.qtyUsed) || 0;
                    const insufficient = qty > material.stockQty;

                    return (
                      <div
                        key={item.rawMaterialId}
                        className="rounded-xl border border-line bg-white p-3"
                      >
                        <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,0.8fr)] sm:items-end">
                          <div>
                            <p className="text-sm font-semibold text-ink">
                              {material.name}
                            </p>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Stok tersedia{" "}
                              <strong className="text-ink">
                                {formatNumber(material.stockQty)}{" "}
                                {material.usageUnit}
                              </strong>
                            </p>
                          </div>
                          <div>
                            <label
                              htmlFor={`batch-material-${item.rawMaterialId}`}
                              className="mb-1 block text-xs font-semibold text-muted-foreground"
                            >
                              Pemakaian ({material.usageUnit})
                            </label>
                            <Input
                              id={`batch-material-${item.rawMaterialId}`}
                              type="number"
                              inputMode="numeric"
                              min={1}
                              value={item.qtyUsed}
                              onChange={(event) =>
                                patchMaterial(
                                  item.rawMaterialId,
                                  event.target.value,
                                )
                              }
                              className="min-h-10 rounded-lg text-xs"
                            />
                          </div>
                        </div>
                        {insufficient ? (
                          <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-berry-soft px-2.5 py-1.5 text-xs font-semibold text-berry">
                            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                            Stok tidak cukup. Kurangi pemakaian atau catat belanja
                            bahan.
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                {fields.materials ? (
                  <p className="text-xs font-semibold text-berry">
                    {fields.materials}
                  </p>
                ) : null}
              </div>
            ) : (
              <div className="flex items-start gap-2 rounded-xl border border-sun-soft bg-sun-soft/60 px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
                <Info className="mt-0.5 size-3.5 shrink-0" />
                Produk ini belum punya resep. Batch akan dicatat sebagai output
                fisik tanpa memotong stok bahan; atur resep di menu Resep &amp;
                HPP agar HPP otomatis akurat.
              </div>
            )
          ) : null}

          {formError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}
        </form>
      </Modal>

      <ReversalDialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Batalkan batch produksi"
        description={
          voiding
            ? `${voiding.batchCode} — ${voiding.productName}. Stok bahan akan dikembalikan.`
            : undefined
        }
        impact={
          voiding
            ? [
                { label: "Jumlah jadi", value: `${formatNumber(voiding.qtyProduced)} pcs` },
                { label: "Reject", value: `${formatNumber(voiding.qtyRejected)} pcs` },
                {
                  label: "Bahan dikembalikan",
                  value: `${formatNumber(voiding.items.length)} jenis`,
                },
              ]
            : undefined
        }
        warning="Pastikan batch ini memang salah input. Pembatalan mengembalikan stok bahan dan tercatat di audit log."
        warningTone="danger"
        reasonLabel="Alasan pembatalan batch"
        reasonPlaceholder="mis. Salah pilih produk saat mencatat produksi"
        confirmLabel="Batalkan batch"
        actionTone="danger"
        endpoint={voiding ? `/api/production/batches/${voiding.id}/void` : ""}
        method="POST"
        successMessage="Batch produksi dibatalkan dan stok bahan dikembalikan."
        onSuccess={refresh}
      />
    </div>
  );
}
