"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Building2,
  CalendarRange,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CirclePlus,
  Coins,
  PackageOpen,
  ReceiptText,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { ProofUploadInput } from "@/components/proof-upload-input";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate, formatNumber, formatRupiah } from "@/lib/format";
import {
  formatUnitCostCents,
  isWeighedOnPurchase,
} from "@/lib/inventory";
import type { BusinessUnitOption } from "@/queries/business-units";
import type { RawMaterialOption } from "@/queries/raw-materials";
import type {
  RawMaterialPurchaseList,
  RawMaterialPurchaseRow,
} from "@/queries/raw-material-purchases";

const PAYMENT_LABELS = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
} as const;

type PaymentMethod = keyof typeof PAYMENT_LABELS;

type PurchaseItemForm = {
  key: string;
  rawMaterialId: string;
  purchaseQty: string;
  totalCost: number;
};

type PurchaseForm = {
  purchaseDate: string;
  supplierName: string;
  /** String kosong berarti nota umum lintas unit usaha. */
  businessUnitId: string;
  paymentMethod: PaymentMethod;
  receiptPhotoKey: string | null;
  note: string;
  recordToFinance: boolean;
  items: PurchaseItemForm[];
};

function newItem(): PurchaseItemForm {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    rawMaterialId: "",
    purchaseQty: "",
    totalCost: 0,
  };
}

function emptyForm(today: string): PurchaseForm {
  return {
    purchaseDate: today,
    supplierName: "",
    businessUnitId: "",
    paymentMethod: "CASH",
    receiptPhotoKey: null,
    note: "",
    recordToFinance: true,
    items: [newItem()],
  };
}

export function PurchaseManager({
  initialPurchases,
  rawMaterials,
  businessUnits,
  canManage,
  today,
  defaultFrom,
}: {
  initialPurchases: RawMaterialPurchaseList;
  rawMaterials: RawMaterialOption[];
  businessUnits: BusinessUnitOption[];
  canManage: boolean;
  today: string;
  defaultFrom: string;
}) {
  const [list, setList] = useState(initialPurchases);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [unitFilter, setUnitFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [reloadToken, setReloadToken] = useState(0);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [voiding, setVoiding] = useState<RawMaterialPurchaseRow | null>(null);

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<PurchaseForm>(() => emptyForm(today));

  const firstLoad = useRef(true);

  const materialById = useMemo(
    () => new Map(rawMaterials.map((material) => [material.id, material])),
    [rawMaterials],
  );

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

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
      if (unitFilter === "SHARED") params.set("businessUnitId", "SHARED");
      else if (unitFilter !== "ALL") params.set("businessUnitId", unitFilter);
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (debouncedSearch) params.set("q", debouncedSearch);

      const result = await apiRequest<RawMaterialPurchaseList>(
        `/api/admin/raw-material-purchases?${params.toString()}`,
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
  }, [from, to, unitFilter, statusFilter, debouncedSearch, page, reloadToken]);

  const grandTotal = form.items.reduce(
    (total, item) => total + (item.totalCost || 0),
    0,
  );

  function refresh() {
    setReloadToken((token) => token + 1);
  }

  function resetFilters() {
    setFrom(defaultFrom);
    setTo(today);
    setUnitFilter("ALL");
    setStatusFilter("ALL");
    setSearch("");
    setPage(1);
  }

  function openCreate() {
    setForm(emptyForm(today));
    setFields({});
    setFormError(null);
    setOpen(true);
  }

  function patchForm(next: Partial<PurchaseForm>) {
    setForm((current) => ({ ...current, ...next }));
  }

  function patchItem(key: string, next: Partial<PurchaseItemForm>) {
    setForm((current) => ({
      ...current,
      items: current.items.map((item) =>
        item.key === key ? { ...item, ...next } : item,
      ),
    }));
  }

  function addItem() {
    setForm((current) => ({
      ...current,
      items: [...current.items, newItem()],
    }));
  }

  function removeItem(key: string) {
    setForm((current) => ({
      ...current,
      items:
        current.items.length > 1
          ? current.items.filter((item) => item.key !== key)
          : current.items,
    }));
  }

  function previewItem(item: PurchaseItemForm) {
    const material = materialById.get(item.rawMaterialId);
    const qty = Number(item.purchaseQty);
    if (!material || !Number.isFinite(qty) || qty <= 0) return null;

    const usageQty = qty * material.conversionFactor;
    if (!Number.isFinite(usageQty) || usageQty <= 0) return null;

    const unitCostCents =
      item.totalCost > 0
        ? Math.round((item.totalCost * 100) / usageQty)
        : 0;

    return { material, usageQty, unitCostCents };
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    setSaving(true);
    setFormError(null);
    setFields({});

    const chosen = form.items.map((item) => item.rawMaterialId).filter(Boolean);
    if (chosen.length !== form.items.length) {
      setSaving(false);
      setFormError("Pilih bahan untuk setiap baris item.");
      return;
    }
    if (new Set(chosen).size !== chosen.length) {
      setSaving(false);
      setFormError(
        "Bahan baku yang sama tidak boleh dipilih dua kali dalam satu nota.",
      );
      return;
    }
    if (
      form.items.some(
        (item) =>
          !Number.isInteger(Number(item.purchaseQty)) ||
          Number(item.purchaseQty) < 1 ||
          item.totalCost < 1,
      )
    ) {
      setSaving(false);
      setFormError("Lengkapi jumlah beli dan total harga setiap item.");
      return;
    }

    const result = await apiRequest("/api/admin/raw-material-purchases", {
      method: "POST",
      json: {
        purchaseDate: form.purchaseDate,
        supplierName: form.supplierName.trim() || undefined,
        businessUnitId: form.businessUnitId || null,
        paymentMethod: form.paymentMethod,
        receiptPhotoKey: form.receiptPhotoKey ?? undefined,
        note: form.note.trim() || undefined,
        recordToFinance: form.recordToFinance,
        items: form.items.map((item) => ({
          rawMaterialId: item.rawMaterialId,
          purchaseQty: Number(item.purchaseQty),
          totalCost: item.totalCost,
        })),
      },
    });

    setSaving(false);

    if (!result.ok) {
      setFormError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success("Belanja barang berhasil dicatat.");
    setOpen(false);
    refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <ReceiptText className="size-3.5" />
            Stok
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Belanja barang
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Catat nota belanja barang; jumlah satuan beli otomatis
            dikonversi ke satuan pakai dan stok diperbarui dengan moving average
            cost.
          </p>
        </div>
        {canManage ? (
          <Button
            size="sm"
            onClick={openCreate}
            className="min-h-11 w-fit text-sm sm:min-h-9"
          >
            <CirclePlus className="size-4" />
            Catat belanja
          </Button>
        ) : null}
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2 sm:gap-3">
        <StatCard
          label="Total belanja aktif"
          value={formatRupiah(list.activeTotalAmount)}
          hint="Nota berstatus ACTIVE pada periode & unit yang dipilih."
          icon={<Coins className="size-4" />}
          accent="brand"
        />
        <StatCard
          label="Nota aktif"
          value={`${formatNumber(list.activeCount)} nota`}
          hint={`${formatNumber(list.total)} nota pada filter status saat ini.`}
          icon={<ReceiptText className="size-4" />}
          accent="leaf"
        />
      </div>

      <section className="card p-3.5 sm:p-4">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end lg:justify-between">
          <div className="grid flex-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label
                htmlFor="purchase-from"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Dari tanggal
              </label>
              <Input
                id="purchase-from"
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
                htmlFor="purchase-to"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Sampai tanggal
              </label>
              <Input
                id="purchase-to"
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
                htmlFor="purchase-unit"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Unit usaha
              </label>
              <Select
                id="purchase-unit"
                value={unitFilter}
                onChange={(event) => {
                  setUnitFilter(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              >
                <option value="ALL">Semua unit</option>
                <option value="SHARED">Umum (bersama)</option>
                {businessUnits.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label
                htmlFor="purchase-status"
                className="mb-1 block text-xs font-semibold text-muted-foreground"
              >
                Status
              </label>
              <Select
                id="purchase-status"
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value);
                  setPage(1);
                }}
                className="min-h-10 rounded-lg text-xs"
              >
                <option value="ALL">Semua</option>
                <option value="ACTIVE">Aktif</option>
                <option value="VOID">Dibatalkan</option>
              </Select>
            </div>
          </div>
          <div className="flex items-end gap-2">
            <div className="relative w-full lg:w-[230px]">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#ad9a8a]" />
              <Input
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
                placeholder="Cari supplier / catatan..."
                className="min-h-10 rounded-lg pl-9 text-sm"
                aria-label="Cari nota belanja"
              />
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="min-h-10 shrink-0"
              onClick={resetFilters}
            >
              Reset
            </Button>
          </div>
        </div>
      </section>

      {loadError ? (
        <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm text-berry">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : null}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <p className="text-sm font-semibold text-ink">
            {loading
              ? "Memuat nota..."
              : `${formatNumber(list.total)} nota ditemukan`}
          </p>
          <p className="text-xs text-muted-foreground">
            Halaman {list.page} dari {list.pageCount}
          </p>
        </div>

        {list.rows.length > 0 ? (
          <div className="space-y-2.5">
            {list.rows.map((purchase) => {
              const expanded = expandedId === purchase.id;
              const isVoid = purchase.status === "VOID";
              return (
                <article
                  key={purchase.id}
                  className={cn(
                    "card overflow-hidden transition",
                    isVoid && "opacity-75",
                  )}
                >
                  <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                          <CalendarRange className="size-3.5" />
                          {formatDate(purchase.purchaseDate)}
                        </span>
                        <Badge
                          tone={isVoid ? "danger" : "success"}
                          dot
                          className="px-1.5 py-0.5 text-xs"
                        >
                          {isVoid ? "Dibatalkan" : "Aktif"}
                        </Badge>
                        <Badge
                          tone={purchase.businessUnitId ? "brand" : "neutral"}
                          className="px-1.5 py-0.5 text-xs"
                        >
                          <Building2 className="size-3" />
                          {purchase.businessUnitName ?? "Umum / semua usaha"}
                        </Badge>
                        <Badge tone="outline" className="px-1.5 py-0.5 text-xs">
                          {PAYMENT_LABELS[purchase.paymentMethod]}
                        </Badge>
                      </div>

                      <p className="text-sm font-semibold text-ink">
                        {purchase.supplierName ?? "Tanpa supplier"}
                      </p>
                      {purchase.note ? (
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {purchase.note}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {purchase.items.length} jenis bahan · dicatat oleh{" "}
                        {purchase.createdByName ?? "Sistem"}
                      </p>
                      {isVoid && purchase.voidReason ? (
                        <p className="text-xs text-berry">
                          Dibatalkan
                          {purchase.voidedByName
                            ? ` oleh ${purchase.voidedByName}`
                            : ""}
                          : {purchase.voidReason}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap items-start gap-3 sm:flex-col sm:items-end">
                      <div className="flex items-center gap-2">
                        {purchase.receiptPhotoKey ? (
                          <ProofThumbnail
                            photoKey={purchase.receiptPhotoKey}
                            label="Foto nota belanja"
                            size="md"
                          />
                        ) : null}
                        <p
                          className={cn(
                            "font-display text-lg font-bold tracking-[-0.02em]",
                            isVoid ? "text-muted-foreground line-through" : "text-ink",
                          )}
                        >
                          {formatRupiah(purchase.totalAmount)}
                        </p>
                      </div>
                      <div className="flex gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setExpandedId(expanded ? null : purchase.id)
                          }
                        >
                          {expanded ? (
                            <ChevronUp className="size-4" />
                          ) : (
                            <ChevronDown className="size-4" />
                          )}
                          Rincian
                        </Button>
                        {canManage && !isVoid ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="text-berry hover:bg-berry-soft"
                            onClick={() => setVoiding(purchase)}
                          >
                            <Trash2 className="size-4" />
                            Void
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {expanded ? (
                    <div className="border-t border-line/80 bg-[#fffaf3]/60 p-4">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[620px] text-sm">
                          <thead>
                            <tr className="text-left text-xs font-semibold text-muted-foreground">
                              <th className="pb-2 pr-3">Bahan</th>
                              <th className="pb-2 pr-3">Jumlah beli</th>
                              <th className="pb-2 pr-3">Jumlah pakai</th>
                              <th className="pb-2 pr-3">Biaya / satuan pakai</th>
                              <th className="pb-2 text-right">Total</th>
                            </tr>
                          </thead>
                          <tbody>
                            {purchase.items.map((item) => (
                              <tr
                                key={item.id}
                                className="border-t border-line/60"
                              >
                                <td className="py-2 pr-3 font-medium text-ink">
                                  {item.rawMaterialName}
                                </td>
                                <td className="py-2 pr-3 text-muted-foreground">
                                  {formatNumber(item.purchaseQty)}{" "}
                                  {item.purchaseUnit}
                                </td>
                                <td className="py-2 pr-3 text-muted-foreground">
                                  {formatNumber(item.usageQty)} {item.usageUnit}
                                </td>
                                <td className="py-2 pr-3 text-muted-foreground">
                                  {formatUnitCostCents(item.unitCostCents)} /{" "}
                                  {item.usageUnit}
                                </td>
                                <td className="py-2 text-right font-semibold text-ink">
                                  {formatRupiah(item.totalCost)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t border-line font-bold text-ink">
                              <td className="pt-2.5" colSpan={4}>
                                Grand total nota
                              </td>
                              <td className="pt-2.5 text-right">
                                {formatRupiah(purchase.totalAmount)}
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            icon={<PackageOpen className="size-5" />}
            title={loading ? "Memuat nota belanja" : "Belum ada nota belanja"}
            description="Catat belanja barang agar stok, moving average cost, dan Buku Kas Umum ikut diperbarui."
            action={
              canManage ? (
                <Button size="sm" onClick={openCreate}>
                  <CirclePlus className="size-3.5" />
                  Catat belanja
                </Button>
              ) : null
            }
          />
        )}

        {list.pageCount > 1 ? (
          <div className="flex items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={list.page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              Sebelumnya
            </Button>
            <p className="text-xs text-muted-foreground">
              Halaman {list.page} / {list.pageCount}
            </p>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={list.page >= list.pageCount || loading}
              onClick={() =>
                setPage((current) => Math.min(list.pageCount, current + 1))
              }
            >
              Berikutnya
            </Button>
          </div>
        ) : null}
      </section>

      <ReversalDialog
        open={Boolean(voiding)}
        onClose={() => setVoiding(null)}
        title="Batalkan nota belanja"
        description={
          voiding
            ? `Nota ${formatDate(voiding.purchaseDate)} senilai ${formatRupiah(voiding.totalAmount)} akan dibatalkan.`
            : undefined
        }
        impact={
          voiding
            ? [
                {
                  label: "Total nota",
                  value: formatRupiah(voiding.totalAmount),
                  tone: "danger",
                },
                { label: "Status", value: "ACTIVE → VOID" },
              ]
            : undefined
        }
        warning="Stok bahan akan dikurangi kembali dan catatan Buku Kas yang terhubung ikut dibatalkan. Pembatalan ditolak bila bahan sudah terpakai produksi."
        warningTone="danger"
        reasonLabel="Alasan pembatalan"
        reasonPlaceholder="mis. Salah input jumlah atau nota ganda"
        confirmLabel="Batalkan nota"
        actionTone="danger"
        endpoint={
          voiding
            ? `/api/admin/raw-material-purchases/${voiding.id}/void`
            : ""
        }
        method="POST"
        successMessage="Nota belanja dibatalkan."
        onSuccess={refresh}
      />

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Catat belanja barang"
        description="Satu nota bisa berisi beberapa bahan. Total nota otomatis dijumlah dari item."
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
              form="purchase-form"
              className="flex-1"
              loading={saving}
            >
              Simpan belanja
            </Button>
          </div>
        }
      >
        <form id="purchase-form" onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Tanggal belanja"
              htmlFor="purchase-date"
              required
              error={fields.purchaseDate}
            >
              <Input
                id="purchase-date"
                type="date"
                value={form.purchaseDate}
                onChange={(event) =>
                  patchForm({ purchaseDate: event.target.value })
                }
              />
            </Field>
            <Field
              label="Metode bayar"
              htmlFor="purchase-payment"
              required
              error={fields.paymentMethod}
            >
              <Select
                id="purchase-payment"
                value={form.paymentMethod}
                onChange={(event) =>
                  patchForm({
                    paymentMethod: event.target.value as PaymentMethod,
                  })
                }
              >
                {Object.entries(PAYMENT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Supplier"
              htmlFor="purchase-supplier"
              optional
              error={fields.supplierName}
            >
              <Input
                id="purchase-supplier"
                value={form.supplierName}
                onChange={(event) =>
                  patchForm({ supplierName: event.target.value })
                }
                placeholder="mis. Pasar Induk"
                maxLength={120}
              />
            </Field>
            <Field
              label="Unit usaha"
              htmlFor="purchase-business-unit"
              optional
              error={fields.businessUnitId}
              hint="Pilih Umum untuk belanja bersama lintas usaha."
            >
              <Select
                id="purchase-business-unit"
                value={form.businessUnitId}
                onChange={(event) =>
                  patchForm({ businessUnitId: event.target.value })
                }
              >
                <option value="">Umum / semua usaha</option>
                {businessUnits.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">
                Catat juga ke Buku Kas Umum
              </p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Pengeluaran kategori <strong>Bahan Baku</strong> sebesar total
                nota akan dibuat otomatis.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.recordToFinance}
              onClick={() =>
                patchForm({ recordToFinance: !form.recordToFinance })
              }
              className={cn(
                "relative h-6 w-11 shrink-0 rounded-full transition",
                form.recordToFinance ? "bg-leaf" : "bg-[#d9ccbe]",
              )}
            >
              <span
                className={cn(
                  "absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow-sm transition",
                  form.recordToFinance && "translate-x-5",
                )}
              />
            </button>
          </div>

          <ProofUploadInput
            value={form.receiptPhotoKey}
            onChange={(key) => patchForm({ receiptPhotoKey: key })}
            folder="purchases"
            label="Foto nota (opsional)"
            hint="Foto struk/nota belanja untuk bukti. JPG/PNG/WebP, otomatis dikompres."
            disabled={saving}
            error={fields.receiptPhotoKey}
          />

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-ink">Item belanja</p>
                <p className="text-xs text-muted-foreground">
                  Isi jumlah sesuai satuan beli. Barang yang ditimbang diisi
                  berat hasil timbangannya dalam gram. Barang yang belum lengkap di Data barang
                  tidak muncul di sini.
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
                Tambah item
              </Button>
            </div>

            <div className="space-y-2.5">
              {form.items.map((item, index) => {
                const preview = previewItem(item);
                const material = materialById.get(item.rawMaterialId);
                const weighed = material ? isWeighedOnPurchase(material) : false;
                const rowError =
                  fields[`items.${index}.rawMaterialId`] ??
                  fields[`items.${index}.purchaseQty`] ??
                  fields[`items.${index}.totalCost`];

                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-line bg-white p-3"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,0.8fr)_minmax(0,1fr)_auto]">
                      <div>
                        <label
                          htmlFor={`purchase-material-${item.key}`}
                          className="mb-1 block text-xs font-semibold text-muted-foreground"
                        >
                          Bahan
                        </label>
                        <Select
                          id={`purchase-material-${item.key}`}
                          value={item.rawMaterialId}
                          onChange={(event) =>
                            patchItem(item.key, {
                              rawMaterialId: event.target.value,
                            })
                          }
                          className="min-h-10 rounded-lg text-xs"
                        >
                          <option value="">Pilih bahan</option>
                          {rawMaterials.map((material) => (
                            <option
                              key={material.id}
                              value={material.id}
                              disabled={
                                material.id !== item.rawMaterialId &&
                                form.items.some(
                                  (other) =>
                                    other.key !== item.key &&
                                    other.rawMaterialId === material.id,
                                )
                              }
                            >
                              {isWeighedOnPurchase(material)
                                ? `${material.name} (ditimbang, gram)`
                                : `${material.name} (${material.purchaseUnit} → ${material.usageUnit})`}
                            </option>
                          ))}
                        </Select>
                      </div>
                      <div>
                        <label
                          htmlFor={`purchase-qty-${item.key}`}
                          className="mb-1 block text-xs font-semibold text-muted-foreground"
                        >
                          {weighed
                            ? "Berat (gram)"
                            : material
                              ? `Jumlah beli (${material.purchaseUnit})`
                              : "Jumlah beli"}
                        </label>
                        <Input
                          id={`purchase-qty-${item.key}`}
                          type="number"
                          inputMode="numeric"
                          min={1}
                          value={item.purchaseQty}
                          onChange={(event) =>
                            patchItem(item.key, {
                              purchaseQty: event.target.value,
                            })
                          }
                          placeholder={weighed ? "mis. 450" : "1"}
                          className="min-h-10 rounded-lg text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`purchase-cost-${item.key}`}
                          className="mb-1 block text-xs font-semibold text-muted-foreground"
                        >
                          Total harga item
                        </label>
                        <MoneyInput
                          id={`purchase-cost-${item.key}`}
                          value={item.totalCost}
                          onValueChange={(value) =>
                            patchItem(item.key, { totalCost: value })
                          }
                          containerClassName="rounded-lg"
                          inputClassName="min-h-10 text-sm"
                        />
                      </div>
                      <div className="flex items-end">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="min-h-10 text-berry hover:bg-berry-soft"
                          disabled={form.items.length <= 1}
                          onClick={() => removeItem(item.key)}
                          aria-label="Hapus item"
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      </div>
                    </div>

                    {preview ? (
                      <p className="mt-2 rounded-lg bg-[#fffaf3] px-2.5 py-1.5 text-xs text-muted-foreground">
                        {isWeighedOnPurchase(preview.material) ? null : (
                          <>
                            Konversi:{" "}
                            <strong className="text-ink">
                              {formatNumber(Number(item.purchaseQty) || 0)}{" "}
                              {preview.material.purchaseUnit}
                            </strong>{" "}
                            ={" "}
                            <strong className="text-ink">
                              {formatNumber(preview.usageQty)}{" "}
                              {preview.material.usageUnit}
                            </strong>{" "}
                            ·{" "}
                          </>
                        )}
                        Estimasi{" "}
                        <strong className="text-ink">
                          {formatUnitCostCents(preview.unitCostCents)} /{" "}
                          {preview.material.usageUnit}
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

          <div className="flex items-center justify-between rounded-xl bg-espresso px-4 py-3 text-white">
            <span className="text-sm font-semibold">Grand total</span>
            <span className="font-display text-xl font-bold">
              {formatRupiah(grandTotal)}
            </span>
          </div>

          <Field
            label="Catatan nota"
            htmlFor="purchase-note"
            optional
            error={fields.note}
          >
            <Textarea
              id="purchase-note"
              value={form.note}
              onChange={(event) => patchForm({ note: event.target.value })}
              placeholder="Nomor nota, detail tambahan, atau keterangan supplier..."
              maxLength={300}
              className="min-h-[68px]"
            />
          </Field>

          {formError ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{formError}</span>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
