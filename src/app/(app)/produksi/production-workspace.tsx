"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  CirclePlus,
  Factory,
  Info,
  PackageCheck,
  PackageOpen,
  RotateCcw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Select } from "@/components/ui/field";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatNumber, formatRupiah } from "@/lib/format";
import type { BusinessUnitOption } from "@/queries/business-units";
import type { DoughRow } from "@/queries/doughs";
import type { ProductionOverview } from "@/queries/production";
import type {
  KitchenStockRow,
  ProductionBatchList,
  ProductionBatchRow,
  ProductionFormMaterial,
  ProductionFormProduct,
} from "@/queries/production-batches";
import { ProductionModal } from "./production-modal";

type TodaySummary = {
  producedQty: number;
  rejectedQty: number;
  batchCount: number;
};

export function ProductionWorkspace({
  overview,
  initialBatches,
  initialKitchenStock,
  initialTodaySummary,
  formOptions,
  doughs,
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
  doughs: DoughRow[];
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

  const [recording, setRecording] = useState(false);
  const firstLoad = useRef(true);

  // Menu hasil adonan hanya dicatat lewat adonannya agar bahannya tidak dobel.
  const plainProducts = useMemo(() => {
    const inDough = new Set(
      doughs.flatMap((dough) => dough.products.map((item) => item.id)),
    );
    return formOptions.products.filter((product) => !inDough.has(product.id));
  }, [doughs, formOptions.products]);

  const totalKitchenStock = kitchenStock.reduce(
    (total, row) => total + row.totalQty,
    0,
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
            onClick={() => setRecording(true)}
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <CirclePlus className="size-4" />
            Catat produksi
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
                      {batch.doughName && batch.doughPortions ? (
                        <p className="text-xs text-muted-foreground">
                          Dari{" "}
                          <strong className="text-ink">{batch.doughName}</strong>
                          , total jadi {formatNumber(batch.doughPortions)} porsi
                        </p>
                      ) : null}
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

      {recording ? (
        <ProductionModal
          doughs={doughs}
          plainProducts={plainProducts}
          materials={formOptions.materials}
          canViewCosts={canViewCosts}
          today={today}
          onClose={() => setRecording(false)}
          onSaved={() => {
            setRecording(false);
            setPage(1);
            refresh();
          }}
        />
      ) : null}

      <ReversalDialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Batalkan batch produksi"
        description={
          voiding
            ? voiding.doughName
              ? `Semua menu dari ${voiding.doughName} pada catatan ini ikut dibatalkan. Stok bahan akan dikembalikan.`
              : `${voiding.batchCode} — ${voiding.productName}. Stok bahan akan dikembalikan.`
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
