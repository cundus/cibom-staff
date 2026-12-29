"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity,
  Banknote,
  Boxes,
  CircleAlert,
  Clock3,
  Inbox,
  QrCode,
  ReceiptText,
  RefreshCw,
  Store,
  Truck,
  UserRound,
} from "lucide-react";
import { toast } from "sonner";
import { AllocationAnomalyBadges } from "@/components/allocation-anomaly-badges";
import { BusinessUnitBadge } from "@/components/business-unit-badge";
import {
  BusinessUnitFilter,
  type BusinessUnitFilterOption,
} from "@/components/business-unit-filter";
import { ForceCloseShiftDialog } from "@/components/force-close-shift-dialog";
import { MaterialQtyEditor } from "@/components/material-qty-editor";
import {
  ProductQtyEditor,
  type AllocationProductOption,
} from "@/components/product-qty-editor";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import {
  cn,
  formatNumber,
  formatRupiah,
  formatTime,
  shiftDuration,
} from "@/lib/format";
import { outletUnit } from "@/lib/inventory";
import type { LiveOpenShift } from "@/queries/live-shifts";
import type { OutletMaterial } from "@/queries/outlet-requests";

type LiveShiftsBoardProps = {
  initialShifts: LiveOpenShift[];
  products: AllocationProductOption[];
  materials: OutletMaterial[];
  businessUnits: BusinessUnitFilterOption[];
  businessUnitId?: string;
  updatedAtLabel: string;
  canManageApprovals: boolean;
  canManageReversal: boolean;
};

function stockTone(remaining: number) {
  if (remaining <= 0) return "border-berry/25 bg-berry-soft text-berry";
  return "border-sun/30 bg-sun-soft text-[#8a6107]";
}

export function LiveShiftsBoard({
  initialShifts,
  products,
  materials,
  businessUnits,
  businessUnitId,
  updatedAtLabel,
  canManageApprovals,
  canManageReversal,
}: LiveShiftsBoardProps) {
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [lastUpdated, setLastUpdated] = useState(updatedAtLabel);
  const [branchId, setBranchId] = useState("");

  const branchOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const shift of initialShifts) {
      map.set(shift.branchId, shift.branchName);
    }
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, "id"));
  }, [initialShifts]);

  // Cabang lama bisa tidak ada lagi setelah filter unit berubah.
  const activeBranchId = branchOptions.some((branch) => branch.id === branchId)
    ? branchId
    : "";

  const shifts = useMemo(
    () =>
      activeBranchId
        ? initialShifts.filter((shift) => shift.branchId === activeBranchId)
        : initialShifts,
    [activeBranchId, initialShifts],
  );

  const summary = useMemo(() => {
    return shifts.reduce(
      (total, shift) => ({
        sales: total.sales + shift.totalSales,
        cash: total.cash + shift.cashSales,
        qris: total.qris + shift.qrisSales,
        transactions: total.transactions + shift.transactionCount,
        restockRequests:
          total.restockRequests + shift.pendingRestockRequestsCount,
        lowStock: total.lowStock + shift.lowStockCount,
        outOfStock: total.outOfStock + shift.outOfStockCount,
        anomalies: total.anomalies + (shift.hasAnomaly ? 1 : 0),
      }),
      {
        sales: 0,
        cash: 0,
        qris: 0,
        transactions: 0,
        restockRequests: 0,
        lowStock: 0,
        outOfStock: 0,
        anomalies: 0,
      },
    );
  }, [shifts]);

  function refresh() {
    setLastUpdated(formatTime(new Date()));
    startRefresh(() => router.refresh());
  }

  // ── Kirim restock cepat ────────────────────────────────────────────────
  const [restockTarget, setRestockTarget] = useState<LiveOpenShift | null>(
    null,
  );
  const [restockQty, setRestockQty] = useState<Record<string, number>>({});
  const [restockMaterialQty, setRestockMaterialQty] = useState<
    Record<string, number>
  >({});
  const [restockNote, setRestockNote] = useState("");
  const [restockError, setRestockError] = useState<string | null>(null);
  const [restockSending, setRestockSending] = useState(false);

  const restockItems = useMemo(
    () =>
      Object.entries(restockQty)
        .filter(([, qty]) => qty > 0)
        .map(([productId, allocatedQty]) => ({ productId, allocatedQty })),
    [restockQty],
  );
  const restockTargetMaterials = useMemo(
    () =>
      restockTarget
        ? filterProductsForBusinessUnit(materials, restockTarget.businessUnitId)
        : materials,
    [materials, restockTarget],
  );
  const restockMaterialItems = useMemo(
    () =>
      restockTargetMaterials.flatMap((material) => {
        const displayQty = restockMaterialQty[material.id] ?? 0;
        if (displayQty <= 0) return [];
        return [
          {
            rawMaterialId: material.id,
            allocatedQty: displayQty * outletUnit(material).factor,
          },
        ];
      }),
    [restockTargetMaterials, restockMaterialQty],
  );
  const restockTotalPcs = restockItems.reduce(
    (sum, item) => sum + item.allocatedQty,
    0,
  );
  const restockMaterialCount = restockMaterialItems.length;

  function openRestock(shift: LiveOpenShift) {
    setRestockTarget(shift);
    setRestockQty({});
    setRestockMaterialQty({});
    setRestockNote("");
    setRestockError(null);
  }

  async function submitRestock(event: React.FormEvent) {
    event.preventDefault();
    if (!restockTarget) return;
    setRestockError(null);
    if (restockItems.length === 0 && restockMaterialItems.length === 0) {
      setRestockError(
        "Tambahkan minimal satu produk atau barang pendukung dengan jumlah di atas 0.",
      );
      return;
    }

    setRestockSending(true);
    const result = await apiRequest<{ allocation: { id: string } }>(
      `/api/admin/shifts/${restockTarget.id}/restock`,
      {
        method: "POST",
        json: {
          items: restockItems,
          materials: restockMaterialItems,
          note: restockNote.trim() || undefined,
        },
      },
    );
    setRestockSending(false);

    if (!result.ok) {
      if (
        result.status === 409 &&
        (!result.fields || Object.keys(result.fields).length === 0)
      ) {
        toast.error(result.error);
        setRestockTarget(null);
        router.refresh();
        return;
      }
      setRestockError(result.error);
      return;
    }

    toast.success(`Restock dikirim ke ${restockTarget.branchName}.`);
    setRestockTarget(null);
    refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Pantau"
        title="Shift berjalan"
        description="Pantau semua gerobak yang sedang berjualan: omzet berjalan, stok kritis, request restock, dan anomali shift."
        actions={
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-xs font-semibold text-muted-foreground sm:flex-none">
              <Clock3 className="size-3.5 shrink-0" />
              <span className="truncate">
                {refreshing ? "Memperbarui…" : `Diperbarui ${lastUpdated}`}
              </span>
            </span>
            <Button
              variant="secondary"
              onClick={refresh}
              loading={refreshing}
              className="min-h-11 shrink-0 text-sm sm:min-h-9"
            >
              <RefreshCw className="size-4" />
              Refresh
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <StatCard
          label="Shift aktif"
          value={formatNumber(shifts.length)}
          icon={<Activity className="size-4" />}
          accent="leaf"
          hint={
            activeBranchId
              ? `Difilter dari ${initialShifts.length} shift`
              : `${summary.transactions} transaksi berjalan`
          }
        />
        <StatCard
          label="Omzet berjalan"
          value={formatRupiah(summary.sales)}
          icon={<Banknote className="size-4" />}
          hint={`Tunai ${formatRupiah(summary.cash)} · QRIS ${formatRupiah(summary.qris)}`}
        />
        <StatCard
          label="Request restock"
          value={formatNumber(summary.restockRequests)}
          icon={<Inbox className="size-4" />}
          accent="sun"
          hint={`${summary.lowStock} stok menipis · ${summary.outOfStock} habis`}
        />
        <StatCard
          label="Anomali aktif"
          value={formatNumber(summary.anomalies)}
          icon={<CircleAlert className="size-4" />}
          accent={summary.anomalies > 0 ? "sun" : "neutral"}
          hint={
            summary.anomalies > 0
              ? "Cek badge merah/kuning di kartu shift"
              : "Tidak ada anomali shift"
          }
        />
      </div>

      <section className="card flex flex-col gap-3 p-3.5 sm:flex-row sm:items-end sm:justify-between sm:p-4">
        <div className="flex w-full flex-col gap-2 sm:flex-row sm:items-end">
          <BusinessUnitFilter
            options={businessUnits}
            value={businessUnitId}
            className="min-h-11"
          />
          <div className="w-full sm:max-w-xs">
            <Field label="Filter cabang" htmlFor="live-branch-filter" optional>
              <Select
                id="live-branch-filter"
                value={activeBranchId}
                onChange={(event) => setBranchId(event.target.value)}
              >
                <option value="">Semua cabang ({initialShifts.length})</option>
                {branchOptions.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Menampilkan {shifts.length} shift
          {activeBranchId ? " di cabang terpilih" : " dari semua cabang"}.
        </p>
      </section>

      {initialShifts.length === 0 ? (
        <section className="card p-4 sm:p-5">
          <EmptyState
            icon={<Store className="size-5" />}
            title="Belum ada shift berjalan"
            description="Saat staff membuka shift, gerobak yang aktif akan muncul di sini beserta omzet dan kondisi stoknya."
            className="py-10"
          />
        </section>
      ) : shifts.length === 0 ? (
        <section className="card p-4 sm:p-5">
          <EmptyState
            icon={<Store className="size-5" />}
            title="Tidak ada shift di cabang ini"
            description="Coba pilih cabang lain atau tampilkan semua cabang."
            action={
              <Button
                variant="secondary"
                onClick={() => setBranchId("")}
                className="min-h-11 text-sm sm:min-h-9"
              >
                Tampilkan semua cabang
              </Button>
            }
            className="py-10"
          />
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:gap-4 xl:grid-cols-2">
          {shifts.map((shift) => (
            <LiveShiftCard
              key={shift.id}
              shift={shift}
              canManageApprovals={canManageApprovals}
              canManageReversal={canManageReversal}
              onSendRestock={() => openRestock(shift)}
            />
          ))}
        </div>
      )}

      <Modal
        open={Boolean(restockTarget)}
        onClose={() => {
          if (!restockSending) setRestockTarget(null);
        }}
        title="Kirim restock"
        description={
          restockTarget
            ? `${restockTarget.branchName} · ${restockTarget.staffName} · buka ${formatTime(restockTarget.openedAt)}`
            : undefined
        }
        size="lg"
        footer={
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              className="min-h-11 sm:min-h-10"
              onClick={() => setRestockTarget(null)}
              disabled={restockSending}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="live-restock-form"
              className="min-h-11 sm:min-h-10"
              loading={restockSending}
            >
              <Truck className="size-4" />
              Kirim ({restockItems.length} produk
              {restockMaterialCount > 0
                ? ` + ${restockMaterialCount} barang`
                : ""}{" "}
              · {formatNumber(restockTotalPcs)} pcs)
            </Button>
          </div>
        }
      >
        {restockTarget ? (
          <form
            id="live-restock-form"
            onSubmit={submitRestock}
            className="space-y-4"
          >
            {restockTarget.lowStockProducts.length > 0 ? (
              <div className="rounded-xl border border-sun/30 bg-sun-soft px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-sm font-bold text-[#8a6107]">
                  <CircleAlert className="size-4" />
                  Produk yang perlu perhatian
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {restockTarget.lowStockProducts.map((product) => (
                    <span
                      key={product.productName}
                      className="rounded-full border border-sun/30 bg-white px-2 py-0.5 text-xs font-semibold text-[#8a6107]"
                    >
                      {product.productName} ·{" "}
                      {product.remaining <= 0
                        ? "habis"
                        : `sisa ${product.remaining}`}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            <Field label="Catatan" htmlFor="live-restock-note" optional>
              <Input
                id="live-restock-note"
                value={restockNote}
                onChange={(event) => setRestockNote(event.target.value)}
                placeholder="mis. Tambahan dari dapur"
                maxLength={300}
              />
            </Field>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">Qty per produk</p>
                <p className="text-xs text-muted-foreground">
                  {formatNumber(restockTotalPcs)} pcs total
                </p>
              </div>
              <ProductQtyEditor
                products={products}
                qty={restockQty}
                onQtyChange={(productId, value) =>
                  setRestockQty((current) => ({
                    ...current,
                    [productId]: value,
                  }))
                }
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-sm font-bold text-ink">
                  Qty barang pendukung
                </p>
                <p className="text-xs text-muted-foreground">
                  {restockMaterialCount} barang dipilih
                </p>
              </div>
              <MaterialQtyEditor
                materials={restockTargetMaterials}
                qty={restockMaterialQty}
                onQtyChange={(rawMaterialId, value) =>
                  setRestockMaterialQty((current) => ({
                    ...current,
                    [rawMaterialId]: value,
                  }))
                }
              />
            </div>

            {restockError ? (
              <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{restockError}</span>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  );
}

function LiveShiftCard({
  shift,
  canManageApprovals,
  canManageReversal,
  onSendRestock,
}: {
  shift: LiveOpenShift;
  canManageApprovals: boolean;
  canManageReversal: boolean;
  onSendRestock: () => void;
}) {
  const totalCritical = shift.lowStockCount + shift.outOfStockCount;
  const hiddenCritical = Math.max(
    0,
    totalCritical - shift.lowStockProducts.length,
  );

  return (
    <article
      className={cn(
        "card flex min-w-0 flex-col overflow-hidden",
        totalCritical > 0 && "border-[#e6b8a2]",
      )}
    >
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <Avatar name={shift.staffName} size="sm" tone="brand" />
            <div className="min-w-0">
              <p className="truncate font-display text-base font-bold text-ink">
                {shift.branchName}
              </p>
              <p className="mt-0.5 flex flex-wrap items-center gap-1 truncate text-xs text-muted-foreground">
                <BusinessUnitBadge name={shift.businessUnitName} />
                <UserRound className="size-3 shrink-0" />
                {shift.staffName}
              </p>
            </div>
          </div>
          <Badge tone="success" dot className="shrink-0">
            Live
          </Badge>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span className="flex items-center gap-1">
            <Store className="size-3" />
            {formatTime(shift.openedAt)} WIB
          </span>
          <span className="size-1 rounded-full bg-[#cdbcaa]" />
          <span suppressHydrationWarning>
            Durasi {shiftDuration(shift.openedAt)}
          </span>
          {shift.openingCash > 0 ? (
            <>
              <span className="size-1 rounded-full bg-[#cdbcaa]" />
              <span>Modal {formatRupiah(shift.openingCash)}</span>
            </>
          ) : null}
        </div>

        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <AllocationAnomalyBadges
            isFallbackAllocation={shift.isFallbackAllocation}
            handoverUnconfirmed={shift.handoverUnconfirmed}
            allocationStatus={shift.allocationStatus}
            allocationHasDiscrepancy={shift.allocationHasDiscrepancy}
            cashToQrisChangeCount={shift.cashToQrisChangeCount}
          />
          {shift.pendingRestockRequestsCount > 0 ? (
            <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
              <Inbox className="size-2.5" />
              Request Restock ({shift.pendingRestockRequestsCount})
            </Badge>
          ) : null}
          {shift.pendingIncomingRestocksCount > 0 ? (
            <Badge tone="brand" className="px-1.5 py-0.5 text-xs">
              <Truck className="size-2.5" />
              Restock Dikirim ({shift.pendingIncomingRestocksCount})
            </Badge>
          ) : null}
          {shift.pendingExpensesCount > 0 ? (
            <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
              <ReceiptText className="size-2.5" />
              Pengeluaran Pending ({shift.pendingExpensesCount})
            </Badge>
          ) : null}
          {shift.outOfStockCount > 0 ? (
            <Badge tone="danger" className="px-1.5 py-0.5 text-xs">
              {shift.outOfStockCount} produk habis
            </Badge>
          ) : null}
          {shift.lowStockCount > 0 ? (
            <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
              {shift.lowStockCount} stok menipis
            </Badge>
          ) : null}
        </div>
      </div>

      <div className="border-y border-line/70 bg-[#fffaf3] px-4 py-3 sm:px-5">
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-muted-foreground">
              Omzet berjalan
            </p>
            <p className="font-display text-lg leading-tight font-extrabold text-ink">
              {formatRupiah(shift.totalSales)}
            </p>
          </div>
          <span className="rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-[#816b59]">
            {shift.transactionCount} transaksi
          </span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
          <div className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5">
            <Banknote className="size-3.5 shrink-0 text-leaf" />
            <span className="text-muted-foreground">Tunai</span>
            <span className="ml-auto truncate font-bold text-ink">
              {formatRupiah(shift.cashSales)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 rounded-lg bg-white px-2.5 py-1.5">
            <QrCode className="size-3.5 shrink-0 text-sky-600" />
            <span className="text-muted-foreground">QRIS</span>
            <span className="ml-auto truncate font-bold text-ink">
              {formatRupiah(shift.qrisSales)}
            </span>
          </div>
        </div>
      </div>

      <div className="px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-sm">
          <span className="flex items-center gap-1.5 font-semibold text-ink">
            <Boxes className="size-3.5 text-[#8b725d]" />
            Sisa {formatNumber(shift.totalRemaining)} /{" "}
            {formatNumber(shift.totalStock)} pcs
          </span>
          <span className="text-xs text-muted-foreground">
            {formatNumber(shift.totalSold)} terjual
          </span>
        </div>

        {shift.lowStockProducts.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {shift.lowStockProducts.map((product) => (
              <span
                key={product.productName}
                className={cn(
                  "rounded-full border px-2 py-0.5 text-xs font-semibold",
                  stockTone(product.remaining),
                )}
              >
                {product.productName} ·{" "}
                {product.remaining <= 0 ? "habis" : `sisa ${product.remaining}`}
              </span>
            ))}
            {hiddenCritical > 0 ? (
              <span className="rounded-full border border-line bg-white px-2 py-0.5 text-xs font-semibold text-muted-foreground">
                +{hiddenCritical} produk lain
              </span>
            ) : null}
          </div>
        ) : (
          <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-leaf">
            <Boxes className="size-3.5" />
            Stok masih aman
          </p>
        )}
      </div>

      <div className="mt-auto flex flex-wrap gap-2 border-t border-line/70 px-4 py-3 sm:px-5">
        {canManageApprovals ? (
          <Button
            size="sm"
            onClick={onSendRestock}
            className="min-h-11 w-full text-sm sm:min-h-9 sm:w-auto"
          >
            <Truck className="size-3.5" />
            Kirim Restock
          </Button>
        ) : null}
        <Link
          href={`/shifts/${shift.id}`}
          className={buttonClass({
            variant: "secondary",
            size: "sm",
            className: "min-h-11 w-full text-sm sm:min-h-9 sm:w-auto",
          })}
        >
          Lihat Detail
        </Link>
        {canManageReversal ? (
          <ForceCloseShiftDialog
            shiftId={shift.id}
            staffName={shift.staffName}
            expectedCash={shift.expectedCash}
            stock={shift.stock}
            triggerLabel="Tutup Paksa"
            triggerClassName="w-full sm:w-auto"
          />
        ) : null}
      </div>
    </article>
  );
}
