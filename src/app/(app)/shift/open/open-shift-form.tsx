"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  CircleAlert,
  Cookie,
  PackageCheck,
  Plus,
  Store,
  TriangleAlert,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  EMPTY_DELIVERY_CHECK,
  OutletDeliveryCheck,
  readDeliveryCheck,
  type DeliveryCheck,
} from "@/components/outlet-delivery-check";
import { HandoverEditor } from "@/components/handover-editor";
import { ProductQtyEditor, QtyStepper } from "@/components/product-qty-editor";
import { useLiveRefresh } from "@/components/use-live-refresh";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import {
  cn,
  formatNumber,
  formatRupiah,
} from "@/lib/format";
import type { AvailableAllocation } from "@/queries/allocations";
import type { HandoverRow } from "@/queries/handovers";
import type { IncomingOutletDelivery } from "@/queries/outlet-requests";
import type { RunningShift } from "@/queries/shifts";
import {
  MasterRequestDialog,
  type MasterRequestBusinessUnitOption,
} from "./master-request-dialog";
import { BranchBusyNotice, JoinShiftCard } from "./running-shift-join";
import { WaitingHandoverCard } from "./waiting-handover-card";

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
  /** Catatan serah terima hari ini yang belum disetujui kedua pihak. */
  handover: HandoverRow | null;
  /** Unit usaha aktif untuk pilihan pada form pengajuan master. */
  businessUnits: MasterRequestBusinessUnitOption[];
  /** Barang pendukung dari gudang yang belum dicek, semua cabang. */
  deliveries: IncomingOutletDelivery[];
  /** Shift yang sedang berjalan; cabangnya tidak bisa dibuka lagi. */
  runningShifts: RunningShift[];
  /** Admin/Owner boleh menambah master langsung; staff memakai pengajuan. */
  canManageMaster: boolean;
};

export function OpenShiftForm({
  branches,
  products,
  allocations,
  handover,
  businessUnits,
  deliveries,
  runningShifts,
  canManageMaster,
}: OpenShiftFormProps) {
  const router = useRouter();
  /** Pilihan staff; `null` berarti mengikuti data terbaru dari server. */
  const [view, setView] = useState<"allocation" | "write" | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [chosenBranchId, setChosenBranchId] = useState(
    branches.length === 1 ? branches[0].id : "",
  );
  const [physicalEnabled, setPhysicalEnabled] = useState(false);
  const [reportedQty, setReportedQty] = useState<Record<string, number>>({});
  const [discrepancyNote, setDiscrepancyNote] = useState("");
  const [extraOpen, setExtraOpen] = useState(false);
  const [extraQty, setExtraQty] = useState<Record<string, number>>({});
  const [deliveryChecks, setDeliveryChecks] = useState<
    Record<string, DeliveryCheck>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const mode =
    view === "write" || (view === "allocation" && allocations.length > 0)
      ? view
      : handover
        ? "waiting"
        : allocations.length > 0
          ? "allocation"
          : "write";
  // Dapur bisa menulis, menyetujui, atau membatalkan dari HP-nya kapan saja.
  // Berhenti saat staff sedang mengisi angka agar paketnya tidak berganti.
  useLiveRefresh(view !== "write" && !submitting && !physicalEnabled && !extraOpen, mode === "waiting" ? 10_000 : 20_000);

  // Paket yang sudah ditujukan ke staff ini didahulukan.
  const selected =
    allocations.find((allocation) => allocation.id === selectedId) ??
    allocations.find((allocation) => allocation.staffId) ??
    allocations[0];
  const branchId =
    mode === "waiting"
      ? (handover?.branchId ?? "")
      : mode === "allocation"
        ? (selected?.branchId ?? chosenBranchId)
        : chosenBranchId;
  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const busyShift = runningShifts.find((shift) => shift.branchId === branchId);

  function selectAllocation(id: string) {
    setSelectedId(id);
    setPhysicalEnabled(false);
    setReportedQty({});
    setDiscrepancyNote("");
    setExtraOpen(false);
    setExtraQty({});
    setSubmitError(null);
  }

  function showView(next: typeof view) {
    setView(next);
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

  const extraProducts = filterProductsForBusinessUnit(
    products,
    selectedBranch?.businessUnitId ?? null,
  ).filter(
    (product) =>
      !allocationItems.some((item) => item.productId === product.id),
  );
  const extraItems = extraOpen
    ? extraProducts
        .filter((product) => (extraQty[product.id] ?? 0) > 0)
        .map((product) => ({ productId: product.id, qty: extraQty[product.id] }))
    : [];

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
        ...(extraItems.length > 0 ? { extraItems } : {}),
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
        : extraItems.length > 0
          ? "Shift dibuka. Barang tambahan sudah masuk kasir."
          : "Shift dibuka dari paket alokasi admin. Selamat jualan!",
    );
    router.replace("/shift/absen");
    router.refresh();
  }

  /** Dapur belum sempat mengecek: jualan tetap jalan, admin diberi tanda. */
  async function submitUnconfirmed() {
    if (!handover || submitting) return;
    setSubmitError(null);
    const checkedDeliveries = readDeliveries();
    if (!checkedDeliveries) return;

    setSubmitting(true);
    const result = await apiRequest<{ shiftId: string }>("/api/shifts", {
      method: "POST",
      json: { handoverId: handover.id, deliveries: checkedDeliveries },
    });
    setSubmitting(false);

    if (!result.ok) {
      setSubmitError(result.error);
      toast.error(result.error);
      if (result.status === 409) router.refresh();
      return;
    }
    toast.success("Shift dibuka. Dapur masih perlu mengecek jumlahnya.");
    router.replace("/shift/absen");
    router.refresh();
  }

  const canOpenUnconfirmed =
    mode === "waiting" && Boolean(handover?.writtenByRecipient);
  const showPrimary = mode === "allocation" || canOpenUnconfirmed;

  function submitPrimary() {
    if (mode === "allocation") void submitAllocation();
    else void submitUnconfirmed();
  }

  const primaryDisabled = submitting || Boolean(busyShift) || !branchId;
  const primaryLabel =
    mode === "allocation"
      ? "Terima & Buka Shift"
      : "Buka shift tanpa menunggu dapur";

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
        </div>

        <div className="mb-5">
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Buka shift hari ini
          </h1>
          <p className="mt-1.5 max-w-lg text-sm leading-relaxed text-muted-foreground">
            {mode === "allocation"
              ? "Periksa jumlah barang, lalu terima dan langsung mulai berjualan."
              : mode === "waiting"
                ? "Jumlah barang harus disetujui dapur dan kamu."
                : "Hitung barang bersama orang dapur, lalu tulis jumlahnya di sini."}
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
                    Paket dagangan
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
                      onChange={(event) => setChosenBranchId(event.target.value)}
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
                    Barang yang dibawa
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Stok kasir mengikuti angka ini sampai admin menyetujui selisih.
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
                        Tercatat: {formatNumber(item.allocatedQty)} pcs ·{" "}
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

              <div className="border-t border-line/80 p-3.5 sm:p-4">
                <button
                  type="button"
                  aria-expanded={extraOpen}
                  onClick={() => {
                    setExtraOpen((current) => !current);
                    setSubmitError(null);
                  }}
                  className="flex min-h-11 w-full items-center gap-2.5 text-left"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                    {extraOpen ? (
                      <X className="size-4" />
                    ) : (
                      <Plus className="size-4" />
                    )}
                  </span>
                  <span className="text-sm font-bold text-ink">
                    {extraOpen
                      ? "Tidak jadi menambah barang"
                      : "Tambah barang yang tidak ada di daftar"}
                  </span>
                </button>
                {extraOpen ? (
                  <div className="mt-3 space-y-2">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      Barang ini langsung bisa dijual. Dapur dan admin melihat
                      tanda untuk mengeceknya.
                    </p>
                    {branchId ? (
                      <ProductQtyEditor
                        products={extraProducts}
                        qty={extraQty}
                        onQtyChange={(productId, value) =>
                          setExtraQty((current) => ({
                            ...current,
                            [productId]: value,
                          }))
                        }
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Pilih cabang dulu agar daftar barangnya sesuai.
                      </p>
                    )}
                  </div>
                ) : null}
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
        ) : mode === "waiting" && handover ? (
          <div className="space-y-4">
            <WaitingHandoverCard
              handover={handover}
              onEdit={() => showView("write")}
            />
            {busyShift ? <BranchBusyNotice shift={busyShift} /> : null}
            {allocations.length > 0 ? (
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => showView("allocation")}
              >
                <PackageCheck className="size-4" />
                Pakai paket yang sudah siap
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <section className="card p-4 sm:p-5">
              <HandoverEditor
                key={handover ? `${handover.id}-${handover.version}` : "new"}
                branches={branches}
                products={products}
                handover={handover ?? undefined}
                submitLabel="Kirim ke dapur"
                onBranchChange={setChosenBranchId}
                onSaved={() => {
                  toast.success("Tersimpan. Minta dapur mengecek jumlahnya.");
                  showView(null);
                  router.refresh();
                }}
                onCancel={
                  handover || allocations.length > 0
                    ? () => showView(null)
                    : undefined
                }
              />
              {busyShift ? <BranchBusyNotice shift={busyShift} /> : null}
            </section>
            {!canManageMaster ? (
              <section className="card p-4 sm:p-5">
                <p className="mb-3 text-sm text-muted-foreground">
                  Cabang atau produk belum terdaftar? Ajukan ke admin.
                </p>
                <div className="flex flex-wrap gap-2">
                  <MasterRequestDialog
                    kind="BRANCH"
                    label="Ajukan cabang"
                    businessUnits={businessUnits}
                  />
                  <MasterRequestDialog
                    kind="PRODUCT"
                    label="Ajukan produk"
                    businessUnits={businessUnits}
                  />
                </div>
              </section>
            ) : null}
          </div>
        )}

        {(showPrimary ? branchDeliveries : []).map((delivery) => (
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
            onClick={() => showView(handover ? null : "write")}
            className="mt-4 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#d7c4b1] px-3 py-3 text-sm font-semibold text-[#8d765f] transition hover:border-brand hover:bg-brand-soft/50 hover:text-brand-dark"
          >
            {handover
              ? "Kembali ke catatan yang menunggu dapur"
              : "Paketmu tidak ada di sini? Catat barang yang dibawa"}
          </button>
        ) : null}

        {canOpenUnconfirmed ? (
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            Dapur tidak menjawab? Kamu tetap bisa jualan. Admin akan melihat
            tanda bahwa jumlahnya belum dicek.
          </p>
        ) : null}

        {showPrimary ? (
          <div className="mt-4 hidden lg:block">
            <Button
              onClick={submitPrimary}
              loading={submitting}
              disabled={primaryDisabled}
              size="lg"
              variant={mode === "allocation" ? "primary" : "secondary"}
              className="w-full"
            >
              <CheckCircle2 className="size-4" />
              {primaryLabel}
            </Button>
          </div>
        ) : null}
      </div>

      {/* Aksi utama mobile */}
      {showPrimary ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas/95 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-xl lg:hidden">
          <div className="mx-auto max-w-lg">
            <div className="mb-2 flex items-center justify-between gap-3 rounded-lg bg-[#fff8ef] px-2.5 py-2 text-xs">
              <span className="truncate font-semibold text-ink">
                {selectedBranch?.name ?? "Pilih cabang"}
              </span>
              <span className="shrink-0 text-muted-foreground">
                {(mode === "allocation"
                  ? allocationItems
                  : (handover?.items ?? [])
                ).length}{" "}
                produk
              </span>
            </div>
            <Button
              onClick={submitPrimary}
              loading={submitting}
              disabled={primaryDisabled}
              variant={mode === "allocation" ? "primary" : "secondary"}
              className="h-12 w-full"
            >
              <CheckCircle2 className="size-4" />
              {primaryLabel}
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
