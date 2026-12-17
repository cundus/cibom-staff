"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CirclePlus,
  PackageOpen,
  Send,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { MaterialPicker } from "@/components/material-picker";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { apiRequest } from "@/lib/client-api";
import { formatDateTime, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  formatStockQty,
  parsePurchaseQty,
  scaleRecipeItemsForQty,
  splitUsageQty,
  toUsageQty,
} from "@/lib/inventory";
import type {
  KitchenMaterial,
  KitchenRequestRow,
} from "@/queries/kitchen-requests";
import type { ProductionFormProduct } from "@/queries/production-batches";

export type KitchenBoardTab = "PENDING" | "HISTORY";

const BOARD_TABS: readonly { tab: KitchenBoardTab; label: string }[] = [
  { tab: "PENDING", label: "Menunggu gudang" },
  { tab: "HISTORY", label: "Riwayat" },
];

type Units = Pick<
  KitchenMaterial,
  "purchaseUnit" | "usageUnit" | "conversionFactor"
>;

/** Jumlah yang diketik beserta satuannya: satuan beli (kg) atau hitung (gram). */
type QtyInput = { text: string; inPurchaseUnit: boolean };

type RequestLine = QtyInput & { rawMaterialId: string };

const STATUS: Record<
  KitchenRequestRow["status"],
  { label: string; tone: "warning" | "success" | "danger" | "neutral" }
> = {
  PENDING: { label: "Menunggu gudang", tone: "warning" },
  SENT: { label: "Sudah dikirim", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
  CANCELLED: { label: "Dibatalkan", tone: "neutral" },
  VOID: { label: "Kiriman dibatalkan", tone: "neutral" },
};

function stockLabel(qty: number, units: Units) {
  return formatStockQty(
    qty,
    units.conversionFactor,
    units.usageUnit,
    units.purchaseUnit,
  );
}

function toQtyInput(usageQty: number, units: Units): QtyInput {
  const { qty, inPurchaseUnit } = splitUsageQty(
    usageQty,
    units.conversionFactor,
  );
  return { text: String(qty).replace(".", ","), inPurchaseUnit };
}

/** Jumlah dalam satuan hitung; `null` bila belum benar. Angka 0 diterima. */
function readQty(input: QtyInput, units: Units): number | null {
  if (/^0+([.,]0*)?$/.test(input.text.trim())) return 0;
  const qty = parsePurchaseQty(input.text);
  if (qty === null) return null;
  return toUsageQty(qty, input.inPurchaseUnit ? units.conversionFactor : 1);
}

function QtyField({
  id,
  label,
  units,
  value,
  onChange,
}: {
  id: string;
  label: string;
  units: Units;
  value: QtyInput;
  onChange: (value: QtyInput) => void;
}) {
  const hasTwoUnits = units.conversionFactor > 1;
  return (
    <div className="grid grid-cols-2 items-end gap-2.5">
      <div>
        <label
          htmlFor={id}
          className="mb-1 block text-xs font-semibold text-muted-foreground"
        >
          {label}
        </label>
        <Input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value.text}
          placeholder={value.inPurchaseUnit && hasTwoUnits ? "mis. 2,5" : "mis. 2"}
          onChange={(event) =>
            onChange({
              ...value,
              text: event.target.value.replace(/[^\d.,]/g, ""),
            })
          }
          className="min-h-11"
        />
      </div>
      {hasTwoUnits ? (
        <Select
          aria-label={`Satuan ${label.toLowerCase()}`}
          value={value.inPurchaseUnit ? "PURCHASE" : "USAGE"}
          onChange={(event) =>
            onChange({
              ...value,
              inPurchaseUnit: event.target.value === "PURCHASE",
            })
          }
          className="min-h-11"
        >
          <option value="PURCHASE">{units.purchaseUnit}</option>
          <option value="USAGE">{units.usageUnit}</option>
        </Select>
      ) : (
        <p className="flex min-h-11 items-center text-sm text-muted-foreground">
          {units.usageUnit}
        </p>
      )}
    </div>
  );
}

function ErrorNote({ children }: { children: string }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

/** Form dapur: isi dari resep atau pilih barang satu per satu. */
function CreateRequestModal({
  onClose,
  onSaved,
  materials,
  products,
}: {
  onClose: () => void;
  onSaved: () => void;
  materials: KitchenMaterial[];
  products: ProductionFormProduct[];
}) {
  const [lines, setLines] = useState<RequestLine[]>([]);
  const [note, setNote] = useState("");
  const [productId, setProductId] = useState("");
  const [targetQty, setTargetQty] = useState("");
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const withRecipe = products.filter((product) => product.recipe);
  const materialById = new Map(
    materials.map((material) => [material.id, material]),
  );

  function fillFromRecipe() {
    const recipe = withRecipe.find(
      (product) => product.id === productId,
    )?.recipe;
    const target = Number(targetQty);
    if (!recipe || !Number.isInteger(target) || target < 1) {
      setError("Pilih produk dan isi jumlah yang mau dibuat.");
      return;
    }
    const needed = scaleRecipeItemsForQty(
      recipe.items,
      recipe.batchYield,
      target,
    );
    const missing = recipe.items.filter(
      (item) => !materialById.has(item.rawMaterialId),
    );
    setError(
      missing.length > 0
        ? `${missing.map((item) => item.rawMaterialName).join(", ")} belum bisa diminta. Periksa di Data barang.`
        : null,
    );
    // Barang di luar resep yang sudah dipilih tetap dipertahankan.
    const neededIds = new Set(needed.map((item) => item.rawMaterialId));
    setLines((current) => [
      ...needed.flatMap((item) => {
        const material = materialById.get(item.rawMaterialId);
        return material
          ? [
              {
                rawMaterialId: material.id,
                ...toQtyInput(item.qtyRequired, material),
              },
            ]
          : [];
      }),
      ...current.filter((line) => !neededIds.has(line.rawMaterialId)),
    ]);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (lines.length === 0) {
      setError("Pilih minimal satu barang.");
      return;
    }
    const items: { rawMaterialId: string; requestedQty: number }[] = [];
    for (const line of lines) {
      const material = materialById.get(line.rawMaterialId)!;
      const requestedQty = readQty(line, material);
      if (!requestedQty) {
        setError(`Jumlah ${material.name} belum benar. Contoh: 2 atau 2,5.`);
        return;
      }
      items.push({ rawMaterialId: material.id, requestedQty });
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest("/api/production/requests", {
      method: "POST",
      json: { note, items },
    });
    setSaving(false);
    if (!result.ok) {
      if (result.status === 409) {
        toast.error(result.error);
        onSaved();
        return;
      }
      setError(result.error);
      return;
    }
    toast.success("Permintaan dikirim ke gudang.");
    onSaved();
  }

  return (
    <>
      <Modal
        open
        onClose={() => {
          if (!saving && !picking) onClose();
        }}
        title="Minta barang ke gudang"
        description="Stok dapur bertambah setelah gudang mengirim barangnya."
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={onClose}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="kitchen-request-form"
              className="flex-1"
              loading={saving}
            >
              Kirim permintaan
            </Button>
          </div>
        }
      >
        <form id="kitchen-request-form" onSubmit={submit} className="space-y-4">
          {withRecipe.length > 0 ? (
            <div className="space-y-2.5 rounded-xl border border-line bg-[#fffaf3] p-3">
              <p className="text-sm font-semibold text-ink">
                Hitung dari resep{" "}
                <span className="font-normal text-muted-foreground">
                  (opsional)
                </span>
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <Select
                  aria-label="Produk yang mau dibuat"
                  value={productId}
                  onChange={(event) => setProductId(event.target.value)}
                  className="min-h-11"
                >
                  <option value="">Pilih produk</option>
                  {withRecipe.map((product) => (
                    <option key={product.id} value={product.id}>
                      {product.name}
                    </option>
                  ))}
                </Select>
                <Input
                  aria-label="Jumlah yang mau dibuat"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  value={targetQty}
                  onChange={(event) =>
                    setTargetQty(event.target.value.replace(/\D/g, ""))
                  }
                  placeholder="Jumlah porsi"
                  className="min-h-11"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={fillFromRecipe}
              >
                Isi bahan sesuai resep
              </Button>
            </div>
          ) : null}

          <div className="space-y-2.5">
            {lines.map((line) => {
              const material = materialById.get(line.rawMaterialId)!;
              const qty = readQty(line, material);
              return (
                <div
                  key={line.rawMaterialId}
                  className="rounded-xl border border-line bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold break-words text-ink">
                        {material.name}
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        Gudang {stockLabel(material.stockQty, material)} · Dapur{" "}
                        {stockLabel(material.kitchenStockQty, material)}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-11 shrink-0 text-berry hover:bg-berry-soft"
                      aria-label={`Hapus ${material.name}`}
                      onClick={() =>
                        setLines((current) =>
                          current.filter(
                            (item) => item.rawMaterialId !== material.id,
                          ),
                        )
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <div className="mt-2">
                    <QtyField
                      id={`request-qty-${material.id}`}
                      label="Jumlah"
                      units={material}
                      value={line}
                      onChange={(value) =>
                        setLines((current) =>
                          current.map((item) =>
                            item.rawMaterialId === material.id
                              ? { ...item, ...value }
                              : item,
                          ),
                        )
                      }
                    />
                  </div>
                  {qty !== null && qty > material.stockQty ? (
                    <p className="mt-2 text-xs font-semibold text-[#8a6107]">
                      Melebihi stok gudang yang tercatat. Permintaan tetap bisa
                      dikirim.
                    </p>
                  ) : null}
                </div>
              );
            })}
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => setPicking(true)}
            >
              <CirclePlus className="size-4" />
              Tambah barang
            </Button>
          </div>

          <Field label="Catatan" htmlFor="request-note" optional>
            <Textarea
              id="request-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              placeholder="mis. Untuk produksi besok pagi"
              className="min-h-[64px]"
            />
          </Field>

          {error ? <ErrorNote>{error}</ErrorNote> : null}
        </form>
      </Modal>

      <MaterialPicker
        open={picking}
        onClose={() => setPicking(false)}
        onPick={(id) => {
          setPicking(false);
          setLines((current) => [
            ...current,
            { rawMaterialId: id, text: "", inPurchaseUnit: true },
          ]);
        }}
        materials={materials}
        usedIds={lines.map((line) => line.rawMaterialId)}
        usedLabel="Sudah dipilih"
        detail={(material) =>
          `Di gudang: ${stockLabel(material.stockQty, material)}`
        }
      />
    </>
  );
}

/** Form gudang: jumlah awal = permintaan, boleh melebihi stok tercatat. */
function SendRequestModal({
  request,
  onClose,
  onSaved,
}: {
  request: KitchenRequestRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [values, setValues] = useState<Record<string, QtyInput>>(() =>
    Object.fromEntries(
      request.items.map((item) => [
        item.rawMaterialId,
        toQtyInput(item.requestedQty, item),
      ]),
    ),
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const items: { rawMaterialId: string; sentQty: number }[] = [];
    for (const item of request.items) {
      const sentQty = readQty(values[item.rawMaterialId], item);
      if (sentQty === null) {
        setError(`Jumlah ${item.name} belum benar. Isi 0 bila tidak dikirim.`);
        return;
      }
      items.push({ rawMaterialId: item.rawMaterialId, sentQty });
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest(
      `/api/production/requests/${request.id}/send`,
      { method: "POST", json: { note, items } },
    );
    setSaving(false);
    if (!result.ok) {
      if (result.status === 409) {
        toast.error(result.error);
        onSaved();
        return;
      }
      setError(result.error);
      return;
    }
    toast.success("Barang dikirim. Stok dapur sudah bertambah.");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Kirim barang ke dapur"
      description="Isi sesuai barang yang benar-benar diserahkan. Isi 0 bila tidak dikirim."
      footer={
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={onClose}
            disabled={saving}
          >
            Batal
          </Button>
          <Button
            type="submit"
            form="kitchen-send-form"
            className="flex-1"
            loading={saving}
          >
            Kirim barang
          </Button>
        </div>
      }
    >
      <form id="kitchen-send-form" onSubmit={submit} className="space-y-3">
        {request.items.map((item) => {
          const remaining =
            item.warehouseQty - (readQty(values[item.rawMaterialId], item) ?? 0);
          return (
            <div
              key={item.rawMaterialId}
              className="rounded-xl border border-line bg-white p-3"
            >
              <p className="text-sm font-semibold break-words text-ink">
                {item.name}
              </p>
              <p className="mt-0.5 mb-2 text-xs leading-relaxed text-muted-foreground">
                Diminta {stockLabel(item.requestedQty, item)} · Di gudang{" "}
                {stockLabel(item.warehouseQty, item)}
              </p>
              <QtyField
                id={`send-qty-${item.rawMaterialId}`}
                label="Dikirim"
                units={item}
                value={values[item.rawMaterialId]}
                onChange={(value) =>
                  setValues((current) => ({
                    ...current,
                    [item.rawMaterialId]: value,
                  }))
                }
              />
              {remaining < 0 ? (
                <p className="mt-2 text-xs font-semibold text-[#8a6107]">
                  Melebihi stok gudang yang tercatat. Tetap bisa dikirim bila
                  barangnya ada; stok menjadi {stockLabel(remaining, item)}.
                </p>
              ) : null}
            </div>
          );
        })}
        <Field label="Catatan" htmlFor="send-note" optional>
          <Textarea
            id="send-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            className="min-h-[64px]"
          />
        </Field>
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </form>
    </Modal>
  );
}

type ReasonAction = "cancel" | "reject" | "void";

const REASON_COPY: Record<
  ReasonAction,
  {
    title: string;
    warning: string;
    placeholder: string;
    confirm: string;
    success: string;
  }
> = {
  cancel: {
    title: "Batalkan permintaan",
    warning: "Permintaan ditutup dan gudang tidak akan mengirim barangnya.",
    placeholder: "mis. Produksi besok tidak jadi",
    confirm: "Batalkan permintaan",
    success: "Permintaan dibatalkan.",
  },
  reject: {
    title: "Tolak permintaan",
    warning: "Dapur akan melihat alasan ini. Stok tidak berubah.",
    placeholder: "mis. Stok kosong, menunggu belanja",
    confirm: "Tolak permintaan",
    success: "Permintaan ditolak.",
  },
  void: {
    title: "Batalkan kiriman",
    warning:
      "Barang dikembalikan dari stok dapur ke stok gudang. Hanya bisa selama barangnya belum terpakai.",
    placeholder: "mis. Salah mengisi jumlah kiriman",
    confirm: "Batalkan kiriman",
    success: "Kiriman dibatalkan dan stok kembali ke gudang.",
  },
};

export function VoidKitchenDeliveryButton({
  requestId,
}: {
  requestId: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const copy = REASON_COPY.void;

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-berry hover:bg-berry-soft"
        onClick={() => setOpen(true)}
      >
        Batalkan kiriman
      </Button>
      <ReversalDialog
        open={open}
        onClose={() => setOpen(false)}
        title={copy.title}
        warning={copy.warning}
        reasonPlaceholder={copy.placeholder}
        confirmLabel={copy.confirm}
        actionTone="danger"
        endpoint={`/api/production/requests/${requestId}/void`}
        method="POST"
        successMessage={copy.success}
        onSuccess={() => router.refresh()}
      />
    </>
  );
}

/**
 * Permintaan barang dapur ke gudang. `side` menentukan tombol yang tampil:
 * dapur membuat dan membatalkan permintaan, gudang mengirim atau menolak.
 */
export function KitchenRequestBoard({
  side,
  pendingRequests,
  historyTotal,
  historyContent,
  activeTab,
  tabHrefs,
  materials = [],
  products = [],
  canOperate,
}: {
  side: "KITCHEN" | "WAREHOUSE";
  pendingRequests: KitchenRequestRow[];
  historyTotal: number;
  historyContent: ReactNode;
  activeTab: KitchenBoardTab;
  tabHrefs: Record<KitchenBoardTab, string>;
  materials?: KitchenMaterial[];
  products?: ProductionFormProduct[];
  canOperate: boolean;
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [sending, setSending] = useState<KitchenRequestRow | null>(null);
  const [reasoning, setReasoning] = useState<{
    request: KitchenRequestRow;
    action: ReasonAction;
  } | null>(null);

  const isKitchen = side === "KITCHEN";
  const copy = reasoning ? REASON_COPY[reasoning.action] : null;

  function saved() {
    setCreating(false);
    setSending(null);
    router.refresh();
  }

  function actions(request: KitchenRequestRow) {
    if (!canOperate) return null;
    const ask = (action: ReasonAction) => () =>
      setReasoning({ request, action });
    if (request.status === "PENDING") {
      return isKitchen ? (
        <Button variant="secondary" className="w-full" onClick={ask("cancel")}>
          Batalkan permintaan
        </Button>
      ) : (
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={ask("reject")}
          >
            Tolak
          </Button>
          <Button className="flex-1" onClick={() => setSending(request)}>
            <Send className="size-4" />
            Kirim barang
          </Button>
        </div>
      );
    }
    if (request.status === "SENT" && !isKitchen) {
      return (
        <Button
          size="sm"
          variant="ghost"
          className="text-berry hover:bg-berry-soft"
          onClick={ask("void")}
        >
          Batalkan kiriman
        </Button>
      );
    }
    return null;
  }

  function card(request: KitchenRequestRow) {
    const status = STATUS[request.status];
    return (
      <article key={request.id} className="card space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-ink">
              {request.requestedByName ?? "Akun dihapus"}
            </p>
            <p className="text-xs text-muted-foreground">
              {formatDateTime(request.createdAt)}
            </p>
          </div>
          <Badge tone={status.tone} className="shrink-0">
            {status.label}
          </Badge>
        </div>
        <ul className="divide-y divide-line/70">
          {request.items.map((item) => (
            <li
              key={item.rawMaterialId}
              className="flex items-baseline justify-between gap-3 py-2 text-sm"
            >
              <span className="min-w-0 break-words text-ink">{item.name}</span>
              <span className="shrink-0 text-right font-semibold text-ink">
                {stockLabel(item.sentQty ?? item.requestedQty, item)}
                {item.sentQty !== null && item.sentQty !== item.requestedQty ? (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Diminta {stockLabel(item.requestedQty, item)}
                  </span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
        {request.note ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            Catatan dapur: {request.note}
          </p>
        ) : null}
        {request.handledAt ? (
          <p className="text-xs leading-relaxed text-muted-foreground">
            {request.handledByName ?? "Akun dihapus"},{" "}
            {formatDateTime(request.handledAt)}
            {request.handleNote ? `: ${request.handleNote}` : ""}
          </p>
        ) : null}
        {actions(request)}
      </article>
    );
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow={isKitchen ? "Produksi" : "Gudang"}
        title={isKitchen ? "Minta barang" : "Permintaan dapur"}
        description={
          isKitchen
            ? "Minta bahan ke gudang sebelum produksi."
            : "Kirim barang yang diminta dapur. Stok gudang langsung berkurang dan stok dapur bertambah."
        }
      />
      {isKitchen && canOperate ? (
        <Button
          className="w-full sm:w-auto"
          onClick={() => setCreating(true)}
        >
          <CirclePlus className="size-4" />
          Minta barang
        </Button>
      ) : null}

      <div
        role="tablist"
        aria-label="Filter status permintaan dapur"
        className="flex flex-wrap gap-1.5"
      >
        {BOARD_TABS.map(({ tab, label }) => {
          const active = tab === activeTab;
          const count = tab === "HISTORY" ? historyTotal : pendingRequests.length;
          return (
            <Link
              key={tab}
              href={tabHrefs[tab]}
              scroll={false}
              role="tab"
              aria-selected={active}
              className={cn(
                "inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition",
                active
                  ? "border-espresso bg-espresso text-white"
                  : "border-line bg-white text-muted-foreground hover:border-[#d8c5b4] hover:text-ink",
              )}
            >
              {label}
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] leading-none font-semibold tabular-nums",
                  active
                    ? "bg-white/20 text-white"
                    : "bg-muted text-muted-foreground",
                )}
              >
                {formatNumber(count)}
              </span>
            </Link>
          );
        })}
      </div>

      <div role="tabpanel">
        {activeTab === "HISTORY" ? (
          historyContent
        ) : pendingRequests.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-2">
            {pendingRequests.map(card)}
          </div>
        ) : (
          <EmptyState
            icon={<PackageOpen className="size-5" />}
            title="Tidak ada permintaan yang menunggu"
            description={
              isKitchen
                ? "Permintaan baru akan tampil di sini sampai gudang mengirim barangnya."
                : "Permintaan baru dari dapur akan tampil di sini."
            }
          />
        )}
      </div>

      {creating ? (
        <CreateRequestModal
          onClose={() => setCreating(false)}
          onSaved={saved}
          materials={materials}
          products={products}
        />
      ) : null}
      {sending ? (
        <SendRequestModal
          request={sending}
          onClose={() => setSending(null)}
          onSaved={saved}
        />
      ) : null}
      <ReversalDialog
        open={Boolean(reasoning)}
        onClose={() => setReasoning(null)}
        title={copy?.title ?? ""}
        warning={copy?.warning}
        reasonPlaceholder={copy?.placeholder}
        confirmLabel={copy?.confirm}
        actionTone="danger"
        endpoint={
          reasoning
            ? `/api/production/requests/${reasoning.request.id}/${reasoning.action}`
            : ""
        }
        method="POST"
        successMessage={copy?.success ?? ""}
        onSuccess={saved}
      />
    </div>
  );
}
