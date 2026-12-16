"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Banknote,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Cookie,
  Minus,
  PackageCheck,
  Plus,
  Search,
  ShieldAlert,
  Sparkles,
  Store,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  EMPTY_DELIVERY_CHECK,
  OutletDeliveryCheck,
  readDeliveryCheck,
  type DeliveryCheck,
} from "@/components/outlet-delivery-check";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import {
  categoryMeta,
  cn,
  formatNumber,
  formatRupiah,
} from "@/lib/format";
import type { AvailableAllocation } from "@/queries/allocations";
import type { IncomingOutletDelivery } from "@/queries/outlet-requests";
import type { RunningShift } from "@/queries/shifts";
import {
  MasterRequestDialog,
  type MasterRequestBusinessUnitOption,
} from "./master-request-dialog";
import { BranchBusyNotice, JoinShiftCard } from "./running-shift-join";

type BranchOption = {
  id: string;
  name: string;
  address: string | null;
  businessUnitId: string;
  businessUnitName: string;
};

type ProductOption = {
  id: string;
  name: string;
  category: string;
  sellPrice: number;
  businessUnitId: string | null;
  businessUnitName?: string | null;
};

type OpenShiftFormProps = {
  branches: BranchOption[];
  products: ProductOption[];
  allocations: AvailableAllocation[];
  /** Unit usaha aktif untuk pilihan pada form pengajuan master. */
  businessUnits: MasterRequestBusinessUnitOption[];
  /** Barang pendukung dari gudang yang belum dicek, semua cabang. */
  deliveries: IncomingOutletDelivery[];
  /** Shift yang sedang berjalan; cabangnya tidak bisa dibuka lagi. */
  runningShifts: RunningShift[];
  /** Admin/Owner boleh menambah master langsung; staff memakai pengajuan. */
  canManageMaster: boolean;
};

function QtyStepper({
  value,
  onChange,
  label,
  min = 0,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  min?: number;
}) {
  return (
    <div className="flex h-11 items-center justify-between rounded-lg border border-line bg-white px-1">
      <button
        type="button"
        onClick={() => onChange(Math.max(min, value - 1))}
        disabled={value <= min}
        className="grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        aria-label={`Kurangi ${label}`}
      >
        <Minus className="size-4" />
      </button>
      <input
        type="text"
        inputMode="numeric"
        value={value}
        onChange={(event) => {
          const digits = event.target.value.replace(/\D/g, "").slice(0, 5);
          onChange(digits ? Math.max(min, Number(digits)) : min);
        }}
        className="w-12 bg-transparent text-center text-base font-bold text-ink outline-none"
        aria-label={`Jumlah ${label}`}
      />
      <button
        type="button"
        onClick={() => onChange(Math.min(100_000, value + 1))}
        className="grid size-9 place-items-center rounded-md text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink"
        aria-label={`Tambah ${label}`}
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function OpeningCashSection({
  value,
  onChange,
  open,
  onToggle,
}: {
  value: number;
  onChange: (value: number) => void;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <section className="card p-3.5 sm:p-4">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sun-soft text-[#a77505]">
            <Wallet className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-bold text-ink">
              Modal kas awal: {formatRupiah(value)}
            </span>
            <span className="block text-xs text-muted-foreground">
              Default Rp 0 — ubah jika ada uang kembalian
            </span>
          </span>
        </span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div className="mt-3 border-t border-dashed border-line pt-3">
          <Field
            label="Uang cash di awal shift"
            htmlFor="opening-cash"
            hint="Uang ini dipakai untuk kembalian dan tidak dihitung sebagai omzet."
          >
            <MoneyInput
              id="opening-cash"
              value={value}
              onValueChange={onChange}
              placeholder="0"
            />
          </Field>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {[0, 50_000, 100_000, 150_000, 200_000].map((amount) => (
              <button
                key={amount}
                type="button"
                onClick={() => onChange(amount)}
                className={cn(
                  "min-h-11 rounded-lg border px-3 text-sm font-semibold transition sm:min-h-9",
                  value === amount
                    ? "border-brand bg-brand-soft text-brand-dark"
                    : "border-line bg-white text-[#776454] hover:border-[#d8c5b4]",
                )}
              >
                {amount === 0 ? "Rp 0" : formatRupiah(amount)}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function OpenShiftForm({
  branches,
  products,
  allocations,
  businessUnits,
  deliveries,
  runningShifts,
  canManageMaster,
}: OpenShiftFormProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"allocation" | "manual">(
    allocations.length > 0 ? "allocation" : "manual",
  );
  const [selectedId, setSelectedId] = useState(allocations[0]?.id ?? "");
  const [branchId, setBranchId] = useState(
    allocations[0]?.branchId ?? (branches.length === 1 ? branches[0].id : ""),
  );
  const [openingCash, setOpeningCash] = useState(0);
  const [cashOpen, setCashOpen] = useState(false);
  const [physicalEnabled, setPhysicalEnabled] = useState(false);
  const [reportedQty, setReportedQty] = useState<Record<string, number>>({});
  const [discrepancyNote, setDiscrepancyNote] = useState("");
  const [manualQty, setManualQty] = useState<Record<string, number>>({});
  const [manualSearch, setManualSearch] = useState("");
  const [deliveryChecks, setDeliveryChecks] = useState<
    Record<string, DeliveryCheck>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const selected = allocations.find((allocation) => allocation.id === selectedId);
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const busyShift = runningShifts.find((shift) => shift.branchId === branchId);

  /**
   * Mode fallback manual hanya menampilkan produk yang cocok dengan unit usaha
   * cabang terpilih, plus produk bersama (`businessUnitId === null`).
   */
  const manualProducts = useMemo(
    () =>
      filterProductsForBusinessUnit(
        products,
        selectedBranch?.businessUnitId ?? null,
      ),
    [products, selectedBranch?.businessUnitId],
  );

  function changeBranch(nextBranchId: string) {
    setBranchId(nextBranchId);
    const nextBranch = branches.find((branch) => branch.id === nextBranchId);
    if (!nextBranch) return;

    const allowedIds = new Set(
      filterProductsForBusinessUnit(products, nextBranch.businessUnitId).map(
        (product) => product.id,
      ),
    );
    setManualQty((current) =>
      Object.fromEntries(
        Object.entries(current).filter(([productId]) =>
          allowedIds.has(productId),
        ),
      ),
    );
  }

  function selectAllocation(id: string) {
    const next = allocations.find((allocation) => allocation.id === id);
    setSelectedId(id);
    changeBranch(
      next?.branchId ?? (branches.length === 1 ? branches[0].id : ""),
    );
    setPhysicalEnabled(false);
    setReportedQty({});
    setDiscrepancyNote("");
    setSubmitError(null);
  }

  const allocationItems = selected?.items ?? [];
  const allocationTotalPcs = allocationItems.reduce(
    (sum, item) => sum + item.allocatedQty,
    0,
  );

  const reportedFor = (productId: string, allocatedQty: number) =>
    reportedQty[productId] ?? allocatedQty;

  const discrepancyItems = physicalEnabled
    ? allocationItems.filter(
        (item) =>
          reportedFor(item.productId, item.allocatedQty) !== item.allocatedQty,
      )
    : [];

  const manualItems = useMemo(
    () =>
      manualProducts
        .filter((product) => (manualQty[product.id] ?? 0) > 0)
        .map((product) => ({
          productId: product.id,
          openingStock: manualQty[product.id] ?? 0,
        })),
    [manualQty, manualProducts],
  );

  const manualTotalPcs = manualItems.reduce(
    (sum, item) => sum + item.openingStock,
    0,
  );

  const manualFiltered = useMemo(() => {
    const query = manualSearch.trim().toLowerCase();
    if (!query) return manualProducts;
    return manualProducts.filter(
      (product) =>
        product.name.toLowerCase().includes(query) ||
        product.category.toLowerCase().includes(query),
    );
  }, [manualSearch, manualProducts]);

  const branchDeliveries = deliveries.filter(
    (delivery) => delivery.branchId === branchId,
  );

  /** Hasil cek semua kiriman cabang ini; `null` bila masih ada yang salah. */
  function readDeliveries() {
    const payloads = [];
    for (const delivery of branchDeliveries) {
      const result = readDeliveryCheck(
        delivery,
        deliveryChecks[delivery.id] ?? EMPTY_DELIVERY_CHECK,
      );
      if (result.error) {
        setSubmitError(result.error);
        toast.error(result.error);
        return null;
      }
      if (result.payload) payloads.push(result.payload);
    }
    return payloads;
  }

  async function submitAllocation() {
    if (!selected || submitting) return;
    setSubmitError(null);

    if (!selected.branchId && !branchId) {
      setSubmitError("Pilih cabang tempat shift ini dibuka.");
      return;
    }
    const checkedDeliveries = readDeliveries();
    if (!checkedDeliveries) return;

    setSubmitting(true);
    const result = await apiRequest<{ shiftId: string }>("/api/shifts", {
      method: "POST",
      json: {
        allocationId: selected.id,
        deliveries: checkedDeliveries,
        ...(selected.branchId ? {} : { branchId }),
        openingCash,
        discrepancies:
          discrepancyItems.length > 0
            ? discrepancyItems.map((item) => ({
                productId: item.productId,
                reportedQty: reportedFor(item.productId, item.allocatedQty),
                note: discrepancyNote.trim() || undefined,
              }))
            : undefined,
      },
    });
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      toast.error(result.error);
      // Mis. cabang baru saja dibuka teman: tampilkan tombol Gabung shift.
      if (result.status === 409) router.refresh();
      return;
    }

    toast.success(
      discrepancyItems.length > 0
        ? "Shift dibuka. Selisih terima dilaporkan ke admin."
        : "Shift dibuka dari paket alokasi admin. Selamat jualan!",
    );
    router.replace("/shift/pos");
    router.refresh();
  }

  async function submitManual() {
    if (submitting) return;
    setSubmitError(null);

    if (!branchId) {
      setSubmitError("Pilih cabang tempat shift ini dibuka.");
      return;
    }
    if (manualItems.length === 0) {
      setSubmitError("Tambahkan minimal satu produk untuk dijual.");
      return;
    }
    const checkedDeliveries = readDeliveries();
    if (!checkedDeliveries) return;

    setSubmitting(true);
    const result = await apiRequest<{ shiftId: string }>("/api/shifts", {
      method: "POST",
      json: {
        branchId,
        openingCash,
        items: manualItems,
        deliveries: checkedDeliveries,
      },
    });
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      toast.error(result.error);
      // Mis. cabang baru saja dibuka teman: tampilkan tombol Gabung shift.
      if (result.status === 409) router.refresh();
      return;
    }

    toast.success("Shift manual dibuka. Selamat jualan!");
    router.replace("/shift/pos");
    router.refresh();
  }

  function submitPrimary() {
    if (mode === "allocation") {
      void submitAllocation();
    } else {
      void submitManual();
    }
  }

  const primaryDisabled =
    submitting ||
    Boolean(busyShift) ||
    (mode === "allocation"
      ? !selected || (!selected.branchId && !branchId)
      : !branchId || manualItems.length === 0);

  const primaryLabel =
    mode === "allocation" ? "Terima & Buka Shift" : "Buka shift manual";

  return (
    <>
      <div className="mx-auto w-full max-w-4xl px-4 pt-4 pb-32 sm:px-6 lg:px-8 lg:pt-7 lg:pb-10">
        <div className="mb-5 flex items-center justify-between">
          <Link
            href="/dashboard"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-xs font-semibold text-muted-foreground transition hover:border-[#d8c6b5] hover:text-ink"
          >
            <ArrowLeft className="size-3.5" />
            Beranda
          </Link>
          <Badge tone="outline">
            {mode === "allocation" ? "Paket admin" : "Mode darurat"}
          </Badge>
        </div>

        <div className="mb-5">
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Buka shift hari ini
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
            {mode === "allocation"
              ? "Periksa stok dari admin, lalu terima dan langsung mulai berjualan."
              : "Isi cabang dan stok awal secara manual. Shift akan ditandai tanpa alokasi admin."}
          </p>
        </div>

        {runningShifts
          .filter((shift) => shift.canJoin)
          .map((shift) => (
            <JoinShiftCard key={shift.id} shift={shift} />
          ))}

        {mode === "allocation" && selected ? (
          <div className="space-y-4">
            <section className="relative overflow-hidden rounded-[26px] bg-espresso p-5 text-white sm:p-6">
              <div className="pointer-events-none absolute -top-14 -right-10 size-52 rounded-full bg-brand/25 blur-3xl" />
              <div className="pointer-events-none absolute inset-0 opacity-20 dotted-light" />
              <div className="relative">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold tracking-[0.08em] text-white/70 uppercase">
                    <PackageCheck className="size-3.5 text-sun" />
                    Paket stok dari Admin
                  </span>
                  <Badge tone="warning" className="px-2 py-0.5 text-xs">
                    {selected.branchId ? "Pintu 1 · terkunci" : "Pintu 2 · fleksibel"}
                  </Badge>
                </div>
                <p className="mt-3 font-display text-xl leading-snug font-bold">
                  {selected.branchName ?? "Cabang dipilih staff"}
                  {selected.staffId ? "" : " · staff bebas"}
                </p>
                <p className="mt-1 text-sm text-white/55">
                  {allocationItems.length} produk ·{" "}
                  {formatNumber(allocationTotalPcs)} pcs siap diterima
                </p>
                {selected.note ? (
                  <p className="mt-3 rounded-xl border border-white/10 bg-white/[0.06] px-3 py-2 text-xs leading-relaxed text-white/65">
                    Catatan admin: {selected.note}
                  </p>
                ) : null}
              </div>
            </section>

            {allocations.length > 1 ? (
              <section className="card p-3.5 sm:p-4">
                <p className="mb-2 text-sm font-bold text-ink">
                  Pilih paket stok
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {allocations.map((allocation) => {
                    const active = allocation.id === selectedId;
                    const total = allocation.items.reduce(
                      (sum, item) => sum + item.allocatedQty,
                      0,
                    );
                    return (
                      <button
                        key={allocation.id}
                        type="button"
                        onClick={() => selectAllocation(allocation.id)}
                        className={cn(
                          "flex items-start gap-2.5 rounded-xl border px-3 py-3 text-left transition",
                          active
                            ? "border-brand bg-brand-soft ring-2 ring-brand/10"
                            : "border-line bg-white hover:border-[#d8c5b4]",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg",
                            active
                              ? "bg-brand text-white"
                              : "bg-[#f6eee5] text-[#8e7764]",
                          )}
                        >
                          <Store className="size-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-ink">
                            {allocation.branchName ?? "Cabang belum ditentukan"}
                          </span>
                          <span className="mt-0.5 block text-xs text-muted-foreground">
                            {allocation.items.length} produk ·{" "}
                            {formatNumber(total)} pcs
                          </span>
                        </span>
                        {active ? (
                          <Check className="mt-1 size-4 shrink-0 text-brand" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ) : null}

            <section className="card p-4 sm:p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Cabang shift
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {selected.branchId
                      ? "Cabang sudah dikunci admin dan tidak bisa diubah."
                      : "Admin belum menentukan cabang. Pilih cabang tempat kamu jualan."}
                  </p>
                </div>
                {selected.branchId ? (
                  <Badge tone="success" className="shrink-0">
                    Terkunci
                  </Badge>
                ) : null}
              </div>

              {selected.branchId ? (
                <div className="mt-3 flex items-center gap-3 rounded-xl border border-leaf/20 bg-leaf-soft/60 px-3.5 py-3">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white text-leaf shadow-sm">
                    <Store className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">
                      {selected.branchName}
                    </p>
                    <p className="text-xs text-[#4f7d67]">
                      {selectedBranch?.address || "Cabang dari admin"}
                    </p>
                  </div>
                </div>
              ) : (
                <div className="mt-3">
                  <Field label="Pilih cabang" htmlFor="allocation-branch" required>
                    <Select
                      id="allocation-branch"
                      value={branchId}
                      onChange={(event) => changeBranch(event.target.value)}
                    >
                      <option value="">Pilih cabang…</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>
                          {branch.name} — {branch.businessUnitName}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  {selectedBranch ? (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      Unit usaha cabang:{" "}
                      <span className="font-semibold text-ink">
                        {selectedBranch.businessUnitName}
                      </span>
                    </p>
                  ) : null}
                </div>
              )}
              {busyShift ? <BranchBusyNotice shift={busyShift} /> : null}
            </section>

            <section className="card overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-line/80 px-4 py-3.5 sm:px-5">
                <div>
                  <h2 className="font-display text-base font-bold text-ink">
                    Barang dari admin
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Stok POS mengikuti angka admin sampai selisih disetujui.
                  </p>
                </div>
                <Badge tone="neutral">
                  {formatNumber(allocationTotalPcs)} pcs
                </Badge>
              </div>

              <div className="divide-y divide-line/70">
                {allocationItems.map((item) => (
                  <div
                    key={item.productId}
                    className="flex items-center gap-3 px-4 py-3 sm:px-5"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#fff7ed] text-[#8d7662]">
                      <Cookie className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">
                        {item.productName}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Admin: {formatNumber(item.allocatedQty)} pcs ·{" "}
                        {formatRupiah(item.unitPrice)}
                      </p>
                    </div>
                    {physicalEnabled ? (
                      <div className="w-32 shrink-0">
                        <QtyStepper
                          value={reportedFor(item.productId, item.allocatedQty)}
                          onChange={(next) =>
                            setReportedQty((current) => ({
                              ...current,
                              [item.productId]: next,
                            }))
                          }
                          label={item.productName}
                        />
                      </div>
                    ) : (
                      <span className="shrink-0 rounded-lg bg-[#f8f1e8] px-3 py-2 text-sm font-bold text-ink">
                        {formatNumber(item.allocatedQty)} pcs
                      </span>
                    )}
                  </div>
                ))}
              </div>

              <div className="border-t border-line/80 bg-[#fffaf3] p-3.5 sm:p-4">
                <button
                  type="button"
                  role="switch"
                  aria-checked={physicalEnabled}
                  onClick={() => {
                    setPhysicalEnabled((current) => !current);
                    setSubmitError(null);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 text-left"
                >
                  <span className="flex items-start gap-2.5">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white text-[#a0710a] shadow-sm">
                      <TriangleAlert className="size-4" />
                    </span>
                    <span>
                      <span className="block text-sm font-bold text-ink">
                        Ada selisih jumlah fisik?
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        Aktifkan untuk melaporkan barang kurang/lebih ke admin.
                      </span>
                    </span>
                  </span>
                  <span
                    className={cn(
                      "relative h-6 w-11 shrink-0 rounded-full transition",
                      physicalEnabled ? "bg-brand" : "bg-[#d9ccbe]",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition",
                        physicalEnabled && "translate-x-5",
                      )}
                    />
                  </span>
                </button>

                {physicalEnabled ? (
                  <div className="mt-3 space-y-3 border-t border-dashed border-line pt-3">
                    <div className="flex items-start gap-2 rounded-xl border border-sun/30 bg-sun-soft px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
                      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                      <span>
                        Stok POS tetap mengikuti angka Admin sampai Admin
                        menyetujui selisih. Laporkan hanya bila memang berbeda.
                      </span>
                    </div>
                    <Field
                      label="Catatan selisih"
                      htmlFor="discrepancy-note"
                      optional
                    >
                      <Textarea
                        id="discrepancy-note"
                        value={discrepancyNote}
                        onChange={(event) =>
                          setDiscrepancyNote(event.target.value)
                        }
                        placeholder="mis. 2 pcs rusak saat dibawa"
                        maxLength={200}
                      />
                    </Field>
                    <p className="text-xs text-muted-foreground">
                      {discrepancyItems.length} produk berbeda dari angka admin.
                    </p>
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        ) : (
          <div className="space-y-4">
            {allocations.length > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setMode("allocation");
                  setSubmitError(null);
                }}
                className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-white px-4 py-3 text-left transition hover:border-[#d8c6b5]"
              >
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  <PackageCheck className="size-4 text-brand" />
                  Kembali ke paket alokasi admin
                </span>
                <ChevronDown className="size-4 rotate-90 text-muted-foreground" />
              </button>
            ) : null}

            <div className="flex items-start gap-3 rounded-2xl border border-berry/15 bg-berry-soft px-4 py-3.5">
              <ShieldAlert className="mt-0.5 size-5 shrink-0 text-berry" />
              <div>
                <p className="text-sm font-bold text-berry">
                  Mode darurat · Tanpa Alokasi Admin
                </p>
                <p className="mt-0.5 text-sm leading-relaxed text-berry">
                  Shift ini akan ditandai merah di laporan admin. Pakai hanya
                  bila belum ada paket stok dari admin.
                </p>
              </div>
            </div>

            {allocations.length === 0 ? (
              <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-[#fffaf3] px-4 py-3 text-sm text-muted-foreground">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
                <span>
                  Belum ada alokasi stok dari admin untuk hari ini. Kamu tetap
                  bisa membuka shift manual di bawah.
                </span>
              </div>
            ) : null}

            <section className="card p-4 sm:p-5">
              <h2 className="font-display text-base font-bold text-ink">
                Cabang shift
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Pilih tempat kamu berjualan hari ini.
              </p>
              <div className="mt-3">
                <Field label="Pilih cabang" htmlFor="manual-branch" required>
                  <Select
                    id="manual-branch"
                    value={branchId}
                    onChange={(event) => changeBranch(event.target.value)}
                  >
                    <option value="">Pilih cabang…</option>
                    {branches.map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name} — {branch.businessUnitName}
                      </option>
                    ))}
                  </Select>
                </Field>
                {selectedBranch ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    Produk yang tampil hanya untuk unit usaha{" "}
                    <span className="font-semibold text-ink">
                      {selectedBranch.businessUnitName}
                    </span>{" "}
                    + produk bersama.
                  </p>
                ) : null}
                {busyShift ? <BranchBusyNotice shift={busyShift} /> : null}
              </div>
              {branches.length === 0 ? (
                <p className="mt-2 text-xs text-berry">
                  Belum ada cabang aktif. Ajukan cabang baru ke admin lewat
                  tombol di bawah.
                </p>
              ) : null}
              {!canManageMaster ? (
                <div className="mt-3 border-t border-dashed border-line pt-3">
                  <p className="mb-2 text-xs text-muted-foreground">
                    Cabang belum terdaftar? Ajukan ke Admin — cabang baru aktif
                    setelah disetujui.
                  </p>
                  <MasterRequestDialog
                    kind="BRANCH"
                    label="Ajukan cabang ke Admin"
                    businessUnits={businessUnits}
                  />
                </div>
              ) : null}
            </section>

            <section className="card overflow-hidden">
              <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-base font-bold text-ink">
                    Stok awal manual
                  </h2>
                  <Badge tone="neutral">
                    {manualItems.length} produk · {formatNumber(manualTotalPcs)} pcs
                  </Badge>
                </div>
                <div className="relative mt-2.5">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
                  <Input
                    value={manualSearch}
                    onChange={(event) => setManualSearch(event.target.value)}
                    placeholder="Cari produk..."
                    className="pl-9"
                    aria-label="Cari produk manual"
                  />
                </div>
                {!canManageMaster ? (
                  <div className="mt-2.5">
                    <MasterRequestDialog
                      kind="PRODUCT"
                      label="Ajukan produk ke Admin"
                      businessUnits={businessUnits}
                    />
                  </div>
                ) : null}
              </div>

              {manualFiltered.length > 0 ? (
                <div className="max-h-[420px] space-y-2 overflow-y-auto p-3.5 sm:p-4">
                  {manualFiltered.map((product) => {
                    const meta = categoryMeta(product.category);
                    const qty = manualQty[product.id] ?? 0;
                    return (
                      <div
                        key={product.id}
                        className={cn(
                          "flex items-center gap-2.5 rounded-xl border px-3 py-2.5",
                          qty > 0
                            ? "border-brand/30 bg-brand-soft/50"
                            : "border-line bg-white",
                        )}
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[#fff7ed] text-base">
                          {meta.emoji}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-ink">
                            {product.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {product.category} · {formatRupiah(product.sellPrice)}
                          </p>
                        </div>
                        <div className="w-32 shrink-0">
                          <QtyStepper
                            value={qty}
                            onChange={(next) =>
                              setManualQty((current) => ({
                                ...current,
                                [product.id]: next,
                              }))
                            }
                            label={product.name}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-4 sm:p-5">
                  <div className="rounded-xl border border-dashed border-line bg-[#fffaf3] px-4 py-6 text-center">
                    <Cookie className="mx-auto size-5 text-brand" />
                    <p className="mt-2 text-sm font-semibold text-ink">
                      Produk tidak ditemukan
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Coba kata kunci lain.
                    </p>
                  </div>
                </div>
              )}

              {manualItems.length > 0 ? (
                <div className="flex items-center justify-between border-t border-line/80 bg-[#fffaf3] px-4 py-3 text-sm sm:px-5">
                  <span className="text-muted-foreground">
                    {manualItems.length} produk dipilih
                  </span>
                  <span className="font-bold text-ink">
                    {formatNumber(manualTotalPcs)} pcs
                  </span>
                </div>
              ) : null}
            </section>
          </div>
        )}

        {branchDeliveries.map((delivery) => (
          <section key={delivery.id} className="card mt-4 p-4 sm:p-5">
            <h2 className="mb-1 font-display text-base font-bold text-ink">
              Barang pendukung dari gudang
            </h2>
            <OutletDeliveryCheck
              delivery={delivery}
              check={deliveryChecks[delivery.id] ?? EMPTY_DELIVERY_CHECK}
              onChange={(check) => {
                setDeliveryChecks((current) => ({
                  ...current,
                  [delivery.id]: check,
                }));
                setSubmitError(null);
              }}
              allowLater
            />
          </section>
        ))}

        <div className="mt-4">
          <OpeningCashSection
            value={openingCash}
            onChange={setOpeningCash}
            open={cashOpen}
            onToggle={() => setCashOpen((current) => !current)}
          />
        </div>

        {submitError ? (
          <div className="mt-4 flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-sm leading-relaxed text-berry">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <span>{submitError}</span>
          </div>
        ) : null}

        {mode === "allocation" && physicalEnabled ? (
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Setelah shift dibuka, stok kasir masih memakai angka admin. Admin
            akan meninjau laporan selisih dan menyesuaikannya bila disetujui.
          </p>
        ) : null}

        {mode === "allocation" ? (
          <button
            type="button"
            onClick={() => {
              setMode("manual");
              setSubmitError(null);
            }}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#d7c4b1] px-3 py-3 text-sm font-semibold text-[#8d765f] transition hover:border-brand hover:bg-brand-soft/50 hover:text-brand-dark"
          >
            Belum ada alokasi dari Admin? Buka shift manual
          </button>
        ) : null}

        <div className="mt-4 hidden lg:block">
          <Button
            onClick={submitPrimary}
            loading={submitting}
            disabled={primaryDisabled}
            size="lg"
            className="w-full"
          >
            {mode === "allocation" ? (
              <CheckCircle2 className="size-4" />
            ) : (
              <Sparkles className="size-4" />
            )}
            {primaryLabel}
          </Button>
        </div>
      </div>

      {/* Aksi utama mobile */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
        <div className="mx-auto max-w-lg">
          <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[#fff8ef] px-2.5 py-2 text-xs">
            <span className="truncate font-semibold text-ink">
              {mode === "allocation"
                ? selected?.branchName ?? selectedBranch?.name ?? "Pilih cabang"
                : selectedBranch?.name ?? "Pilih cabang"}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {mode === "allocation"
                ? `${allocationItems.length} produk · kas ${formatRupiah(openingCash)}`
                : `${manualItems.length} produk · kas ${formatRupiah(openingCash)}`}
            </span>
          </div>
          <Button
            onClick={submitPrimary}
            loading={submitting}
            disabled={primaryDisabled}
            className="h-12 w-full"
          >
            {mode === "allocation" ? (
              <CheckCircle2 className="size-4" />
            ) : (
              <Banknote className="size-4" />
            )}
            {primaryLabel}
          </Button>
        </div>
      </div>
    </>
  );
}
