"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CircleAlert,
  CirclePlus,
  PackageOpen,
  Send,
} from "lucide-react";
import { toast } from "sonner";
import {
  EMPTY_OUTLET_REQUEST,
  OutletRequestFields,
  toOutletRequestInput,
} from "@/components/outlet-request-fields";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import {
  formatOutletQty,
  outletQtyText,
  outletUnit,
  parseOutletQty,
} from "@/lib/inventory";
import { OUTLET_REQUEST_STATUS } from "@/lib/outlet-requests";
import { cn } from "@/lib/utils";
import type { OutletMaterial, OutletRequestRow } from "@/queries/outlet-requests";

type OutletRequestStatus = OutletRequestRow["status"];

export type BoardTab = "DISCREPANCY" | "PENDING" | "SENT" | "HISTORY";

type OpenStatus = Exclude<BoardTab, "HISTORY">;

const BOARD_TABS: readonly { tab: BoardTab; label: string }[] = [
  { tab: "DISCREPANCY", label: "Ada selisih" },
  { tab: "PENDING", label: "Menunggu gudang" },
  { tab: "SENT", label: "Sudah dikirim" },
  { tab: "HISTORY", label: "Riwayat" },
];

const EMPTY_STATE_COPY: Record<
  OutletRequestStatus,
  { title: string; description: string }
> = {
  DISCREPANCY: {
    title: "Tidak ada selisih",
    description: "Semua kiriman yang dicek staff sudah sesuai.",
  },
  PENDING: {
    title: "Tidak ada permintaan menunggu",
    description: "Permintaan baru tampil di sini setelah staff menutup shift.",
  },
  SENT: {
    title: "Tidak ada kiriman berjalan",
    description: "Barang yang dikirim dan belum dicek staff tampil di sini.",
  },
  RECEIVED: {
    title: "Belum ada yang diterima",
    description: "Permintaan yang sudah dicek dan sesuai staff tampil di sini.",
  },
  REJECTED: {
    title: "Belum ada yang ditolak",
    description: "Permintaan yang ditolak gudang tampil di sini.",
  },
  NOT_NEEDED: {
    title: "Tidak ada yang tidak butuh barang",
    description: "Permintaan tanpa kebutuhan barang tampil di sini.",
  },
  CANCELLED: {
    title: "Belum ada yang diganti",
    description: "Permintaan yang diganti permintaan baru tampil di sini.",
  },
  VOID: {
    title: "Belum ada kiriman dibatalkan",
    description: "Kiriman yang dibatalkan gudang tampil di sini.",
  },
};

type RequestItem = OutletRequestRow["items"][number];
type BranchOption = { id: string; name: string; businessUnitId: string };
type ProductOption = {
  id: string;
  name: string;
  businessUnitId: string | null;
};
type PendingAllocation = { branchId: string | null; date: string };

function dateLabel(dateKey: string) {
  return formatDate(`${dateKey}T12:00:00+07:00`);
}

function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
      <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function Warning({ children }: { children: ReactNode }) {
  return (
    <p className="mt-2 text-xs leading-relaxed font-semibold text-[#8a6107]">
      {children}
    </p>
  );
}

function ModalActions({
  form,
  label,
  saving,
  onClose,
}: {
  form: string;
  label: string;
  saving: boolean;
  onClose: () => void;
}) {
  return (
    <div className="flex gap-2">
      <Button
        variant="secondary"
        className="flex-1"
        onClick={onClose}
        disabled={saving}
      >
        Batal
      </Button>
      <Button type="submit" form={form} className="flex-1" loading={saving}>
        {label}
      </Button>
    </div>
  );
}

/** Admin membuat permintaan, mis. cabang baru atau shift yang ditutup paksa. */
function CreateModal({
  branches,
  products,
  materials,
  onClose,
  onSaved,
}: {
  branches: BranchOption[];
  products: ProductOption[];
  materials: OutletMaterial[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [branchId, setBranchId] = useState("");
  const [value, setValue] = useState(EMPTY_OUTLET_REQUEST);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unitId = branches.find((branch) => branch.id === branchId)
    ?.businessUnitId;
  const unitProducts = filterProductsForBusinessUnit(products, unitId);
  const unitMaterials = filterProductsForBusinessUnit(materials, unitId);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const input = toOutletRequestInput(value, unitProducts, unitMaterials);
    if (!branchId) {
      setError("Pilih cabang.");
      return;
    }
    if (input.products.length + input.materials.length === 0) {
      setError("Isi jumlah minimal satu barang.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest("/api/outlet-requests", {
      method: "POST",
      json: { branchId, ...input },
    });
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    toast.success("Permintaan dibuat. Lanjutkan dengan Kirim barang.");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Buat permintaan cabang"
      description="Untuk cabang yang belum sempat meminta lewat tutup shift."
      footer={
        <ModalActions
          form="outlet-create-form"
          label="Simpan permintaan"
          saving={saving}
          onClose={onClose}
        />
      }
    >
      <form id="outlet-create-form" onSubmit={submit} className="space-y-4">
        <Field label="Cabang" htmlFor="outlet-branch" required>
          <Select
            id="outlet-branch"
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            <option value="">Pilih cabang</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </Select>
        </Field>
        {branchId ? (
          <OutletRequestFields
            products={unitProducts}
            materials={unitMaterials}
            value={value}
            onChange={setValue}
          />
        ) : null}
        {error ? <ErrorNote>{error}</ErrorNote> : null}
      </form>
    </Modal>
  );
}

/** Stok yang tersedia untuk satu baris; dagangan memakai stok barang jadi. */
function availableQty(item: RequestItem, productStock: Record<string, number>) {
  return item.productId
    ? (productStock[item.productId] ?? 0)
    : (item.warehouseQty ?? 0);
}

/** Admin menyesuaikan jumlah lalu mengirim. */
function SendModal({
  request,
  productStock,
  pendingAllocations,
  today,
  onClose,
  onSaved,
}: {
  request: OutletRequestRow;
  productStock: Record<string, number>;
  pendingAllocations: PendingAllocation[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(
    request.neededDate < today ? today : request.neededDate,
  );
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      request.items.map((item) => [
        item.id,
        outletQtyText(item.requestedQty, outletUnit(item).factor),
      ]),
    ),
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const qtyOf = (item: RequestItem) =>
    parseOutletQty(texts[item.id], outletUnit(item).factor);
  const sendsProducts = request.items.some(
    (item) => item.productId && (qtyOf(item) ?? 0) > 0,
  );
  const hasPackage = pendingAllocations.some(
    (row) => row.branchId === request.branchId && row.date === date,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const items: { itemId: string; sentQty: number }[] = [];
    for (const item of request.items) {
      const sentQty = qtyOf(item);
      if (sentQty === null) {
        setError(`Jumlah ${item.name} belum benar. Isi 0 bila tidak dikirim.`);
        return;
      }
      items.push({ itemId: item.id, sentQty });
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(
      `/api/outlet-requests/${request.id}/send`,
      { method: "POST", json: { allocationDate: date, note, items } },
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
    toast.success("Barang dikirim. Staff akan mengeceknya saat buka shift.");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Kirim ke ${request.branchName}`}
      description="Isi sesuai barang yang benar-benar dikirim. Isi 0 bila tidak dikirim."
      footer={
        <ModalActions
          form="outlet-send-form"
          label="Kirim barang"
          saving={saving}
          onClose={onClose}
        />
      }
    >
      <form id="outlet-send-form" onSubmit={submit} className="space-y-3">
        <Field
          label="Untuk jualan tanggal"
          htmlFor="outlet-date"
          hint="Dagangan muncul saat staff buka shift di tanggal ini."
        >
          <Input
            id="outlet-date"
            type="date"
            min={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            required
          />
        </Field>
        {sendsProducts && hasPackage ? (
          <Warning>
            Cabang ini sudah punya paket dagangan di tanggal tersebut. Isi 0
            pada dagangan bila tidak ingin mengirim dua kali.
          </Warning>
        ) : null}
        {request.items.map((item) => {
          const available = availableQty(item, productStock);
          const qty = qtyOf(item);
          return (
            <div
              key={item.id}
              className="rounded-xl border border-line bg-white p-3"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold break-words text-ink">
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    Diminta {formatOutletQty(item.requestedQty, item)} · Stok{" "}
                    {formatOutletQty(available, item)}
                  </p>
                </div>
                <label className="flex shrink-0 items-center gap-2">
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={`Jumlah ${item.name} yang dikirim`}
                    value={texts[item.id]}
                    onChange={(event) =>
                      setTexts((current) => ({
                        ...current,
                        [item.id]: event.target.value.replace(/[^\d.,]/g, ""),
                      }))
                    }
                    className="h-11 w-20 px-2 text-right"
                  />
                  <span className="text-xs text-muted-foreground">
                    {outletUnit(item).label}
                  </span>
                </label>
              </div>
              {item.productId && (qty ?? 0) > available ? (
                <Warning>
                  Melebihi stok dagangan yang tercatat. Tetap bisa dikirim bila
                  barangnya memang ada.
                </Warning>
              ) : null}
              {!item.productId && (qty ?? 0) > available ? (
                <Warning>
                  Melebihi stok gudang yang tercatat. Tetap bisa dikirim bila
                  barangnya ada; stok menjadi{" "}
                  {formatOutletQty(available - (qty ?? 0), item)}.
                </Warning>
              ) : null}
              {!item.hasCost ? (
                <Warning>
                  Harga barang ini masih 0, jadi biaya cabang tidak terhitung.
                </Warning>
              ) : null}
            </div>
          );
        })}
        <Field label="Catatan untuk staff" htmlFor="outlet-send-note" optional>
          <Textarea
            id="outlet-send-note"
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

const DECISIONS = [
  {
    value: "FOLLOW_STAFF",
    label: "Ikuti hitungan staff",
    detail:
      "Jumlah kirim salah hitung atau barangnya masih di gudang. Stok gudang dan biaya cabang disesuaikan.",
  },
  {
    value: "KEEP_SENT",
    label: "Tetap jumlah yang dikirim",
    detail:
      "Barang memang sudah keluar, mis. hilang atau rusak di jalan. Tetap menjadi biaya cabang.",
  },
] as const;

function ResolveModal({
  request,
  onClose,
  onSaved,
}: {
  request: OutletRequestRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [decision, setDecision] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const different = request.items.filter(
    (item) => item.receivedQty !== null && item.receivedQty !== item.sentQty,
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!decision) {
      setError("Pilih salah satu keputusan.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(
      `/api/outlet-requests/${request.id}/resolve`,
      { method: "POST", json: { decision, note } },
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
    toast.success("Selisih sudah diselesaikan.");
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Selesaikan selisih"
      description={`${request.branchName}, dicek oleh ${request.receivedByName ?? "akun dihapus"}`}
      footer={
        <ModalActions
          form="outlet-resolve-form"
          label="Simpan keputusan"
          saving={saving}
          onClose={onClose}
        />
      }
    >
      <form id="outlet-resolve-form" onSubmit={submit} className="space-y-4">
        <ul className="divide-y divide-line/70 rounded-xl border border-line bg-white px-3">
          {different.map((item) => (
            <li
              key={item.id}
              className="flex items-baseline justify-between gap-3 py-2.5 text-sm"
            >
              <span className="min-w-0 font-semibold break-words text-ink">
                {item.name}
              </span>
              <span className="shrink-0 text-right text-xs text-muted-foreground">
                Dikirim {formatOutletQty(item.sentQty ?? 0, item)}
                <span className="block font-semibold text-berry">
                  Diterima {formatOutletQty(item.receivedQty ?? 0, item)}
                </span>
              </span>
            </li>
          ))}
        </ul>
        {request.receiveNote ? (
          <p className="text-sm text-muted-foreground">
            Catatan staff: {request.receiveNote}
          </p>
        ) : null}
        <div
          role="radiogroup"
          aria-label="Keputusan selisih"
          className="space-y-2"
        >
          {DECISIONS.map((option) => {
            const active = decision === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => {
                  setDecision(option.value);
                  setError(null);
                }}
                className={`w-full rounded-xl border px-3.5 py-3 text-left transition ${
                  active
                    ? "border-brand bg-brand-soft"
                    : "border-line bg-white hover:border-[#d8c5b4]"
                }`}
              >
                <span className="block text-sm font-semibold text-ink">
                  {option.label}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {option.detail}
                </span>
              </button>
            );
          })}
        </div>
        <Field label="Catatan" htmlFor="outlet-resolve-note" optional>
          <Textarea
            id="outlet-resolve-note"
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

const REASON_COPY = {
  reject: {
    title: "Tolak permintaan",
    warning: "Staff akan melihat alasan ini. Stok tidak berubah.",
    placeholder: "mis. Cabang besok libur",
    success: "Permintaan ditolak.",
  },
  void: {
    title: "Batalkan kiriman",
    warning:
      "Stok gudang dikembalikan dan paket dagangannya dibatalkan. Hanya bisa selama staff belum memakainya.",
    placeholder: "mis. Salah mengisi jumlah kiriman",
    success: "Kiriman dibatalkan dan stok kembali ke gudang.",
  },
} as const;

type Dialog =
  | { kind: "create" }
  | {
      kind: "send" | "resolve" | keyof typeof REASON_COPY;
      request: OutletRequestRow;
    };

/** Jumlah yang paling relevan untuk status saat ini beserta pembandingnya. */
function ItemQty({ item }: { item: RequestItem }) {
  const main = item.finalQty ?? item.sentQty ?? item.requestedQty;
  const notes: string[] = [];
  if (item.sentQty !== null && item.sentQty !== item.requestedQty) {
    notes.push(`Diminta ${formatOutletQty(item.requestedQty, item)}`);
  }
  if (item.receivedQty !== null && item.receivedQty !== item.sentQty) {
    notes.push(`Dikirim ${formatOutletQty(item.sentQty ?? 0, item)}`);
    notes.push(`Diterima ${formatOutletQty(item.receivedQty, item)}`);
  }
  return (
    <span className="shrink-0 text-right font-semibold text-ink">
      {formatOutletQty(main, item)}
      {notes.map((text) => (
        <span
          key={text}
          className="block text-xs font-normal text-muted-foreground"
        >
          {text}
        </span>
      ))}
    </span>
  );
}

export function OutletRequestBoard({
  openRequests,
  historyTotal,
  historyContent,
  activeTab,
  tabHrefs,
  branches,
  products,
  materials,
  productStock,
  pendingAllocations,
  today,
  canSend,
}: {
  openRequests: OutletRequestRow[];
  historyTotal: number;
  historyContent: ReactNode;
  activeTab: BoardTab;
  tabHrefs: Record<BoardTab, string>;
  branches: BranchOption[];
  products: ProductOption[];
  materials: OutletMaterial[];
  productStock: Record<string, number>;
  pendingAllocations: PendingAllocation[];
  today: string;
  /** Kirim membuat alokasi dagangan, jadi butuh izin persetujuan. */
  canSend: boolean;
}) {
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const reasonKind =
    dialog?.kind === "reject" || dialog?.kind === "void" ? dialog.kind : null;
  const copy = reasonKind ? REASON_COPY[reasonKind] : null;

  function saved() {
    close();
    router.refresh();
  }

  const counts: Record<OpenStatus, number> = {
    DISCREPANCY: openRequests.filter(
      (request) => request.status === "DISCREPANCY",
    ).length,
    PENDING: openRequests.filter((request) => request.status === "PENDING")
      .length,
    SENT: openRequests.filter((request) => request.status === "SENT").length,
  };
  const activeRows =
    activeTab === "HISTORY"
      ? []
      : openRequests.filter((request) => request.status === activeTab);
  const emptyCopy =
    activeTab === "HISTORY" ? null : EMPTY_STATE_COPY[activeTab];

  function actions(request: OutletRequestRow) {
    if (request.status === "PENDING") {
      return (
        <div className="flex gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            onClick={() => setDialog({ kind: "reject", request })}
          >
            Tolak
          </Button>
          {canSend ? (
            <Button
              className="flex-1"
              onClick={() => setDialog({ kind: "send", request })}
            >
              <Send className="size-4" />
              Kirim barang
            </Button>
          ) : null}
        </div>
      );
    }
    if (request.status === "DISCREPANCY") {
      return (
        <Button
          className="w-full"
          onClick={() => setDialog({ kind: "resolve", request })}
        >
          Selesaikan selisih
        </Button>
      );
    }
    if (request.status === "SENT" && canSend) {
      return (
        <Button
          size="sm"
          variant="ghost"
          className="text-berry hover:bg-berry-soft"
          onClick={() => setDialog({ kind: "void", request })}
        >
          Batalkan kiriman
        </Button>
      );
    }
    return null;
  }

  function card(request: OutletRequestRow) {
    const status = OUTLET_REQUEST_STATUS[request.status];
    return (
      <article key={request.id} className="card space-y-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words text-ink">
              {request.branchName}
            </p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Untuk {dateLabel(request.neededDate)} · diminta{" "}
              {request.requestedByName ?? "akun dihapus"},{" "}
              {formatDateTime(request.createdAt)}
            </p>
          </div>
          <Badge tone={status.tone} className="shrink-0">
            {status.label}
          </Badge>
        </div>
        {request.items.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {request.items.map((item) => (
              <li
                key={item.id}
                className="flex items-baseline justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0 break-words text-ink">
                  {item.name}
                </span>
                <ItemQty item={item} />
              </li>
            ))}
          </ul>
        ) : null}
        <div className="space-y-1 text-xs leading-relaxed text-muted-foreground empty:hidden">
          {request.note ? <p>Catatan staff: {request.note}</p> : null}
          {request.handledAt ? (
            <p>
              {request.status === "REJECTED" ||
              request.status === "VOID" ||
              request.status === "CANCELLED"
                ? "Ditutup"
                : "Dikirim"}{" "}
              {request.handledByName ?? "akun dihapus"},{" "}
              {formatDateTime(request.handledAt)}
              {request.handleNote ? `: ${request.handleNote}` : ""}
            </p>
          ) : null}
          {request.receivedAt ? (
            <p>
              Dicek {request.receivedByName ?? "akun dihapus"},{" "}
              {formatDateTime(request.receivedAt)}
              {request.receiveNote ? `: ${request.receiveNote}` : ""}
            </p>
          ) : null}
          {request.resolveNote ? (
            <p>Keputusan selisih: {request.resolveNote}</p>
          ) : null}
        </div>
        {actions(request)}
      </article>
    );
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Gudang"
        title="Permintaan gerobak"
        description="Barang untuk jualan besok yang diminta staff saat tutup shift. Barang pendukung menjadi biaya cabang begitu dikirim."
      />
      <Button
        variant="secondary"
        className="w-full sm:w-auto"
        onClick={() => setDialog({ kind: "create" })}
      >
        <CirclePlus className="size-4" />
        Buat permintaan cabang
      </Button>

      <div
        role="tablist"
        aria-label="Filter status permintaan gerobak"
        className="flex flex-wrap gap-1.5"
      >
        {BOARD_TABS.map(({ tab, label }) => {
          const active = tab === activeTab;
          const count = tab === "HISTORY" ? historyTotal : counts[tab];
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
                    : tab === "DISCREPANCY" && count > 0
                      ? "bg-berry-soft text-berry"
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
        ) : activeRows.length > 0 ? (
          <div className="grid gap-3 lg:grid-cols-2">{activeRows.map(card)}</div>
        ) : emptyCopy ? (
          <EmptyState
            icon={<PackageOpen className="size-5" />}
            title={emptyCopy.title}
            description={emptyCopy.description}
          />
        ) : null}
      </div>

      {dialog?.kind === "create" ? (
        <CreateModal
          branches={branches}
          products={products}
          materials={materials}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      {dialog?.kind === "send" ? (
        <SendModal
          request={dialog.request}
          productStock={productStock}
          pendingAllocations={pendingAllocations}
          today={today}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      {dialog?.kind === "resolve" ? (
        <ResolveModal
          request={dialog.request}
          onClose={close}
          onSaved={saved}
        />
      ) : null}
      <ReversalDialog
        open={Boolean(reasonKind)}
        onClose={close}
        title={copy?.title ?? ""}
        warning={copy?.warning}
        reasonPlaceholder={copy?.placeholder}
        confirmLabel={copy?.title}
        actionTone="danger"
        endpoint={
          dialog && reasonKind && dialog.kind !== "create"
            ? `/api/outlet-requests/${dialog.request.id}/${reasonKind}`
            : ""
        }
        method="POST"
        successMessage={copy?.success ?? ""}
        onSuccess={saved}
      />
    </div>
  );
}
