"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert } from "lucide-react";
import {
  ProductQtyEditor,
  type AllocationProductOption,
} from "@/components/product-qty-editor";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { MOVE_REASONS } from "@/lib/schedule";
import { formatClock, lateLimit } from "@/lib/attendance";
import { apiRequest } from "@/lib/client-api";
import { formatNumber } from "@/lib/format";
import type { ActiveHandover, HandoverRow } from "@/queries/handovers";

export type HandoverBranchOption = {
  id: string;
  name: string;
  businessUnitId: string;
  businessUnitName: string;
  openTime?: string | null;
  lateToleranceMin?: number;
};

/** Penempatan staff di hari jualan yang sedang disiapkan. */
export type HandoverSchedule = {
  staffId: string;
  branchId: string;
  isTraining: boolean;
};

export type HandoverProductOption = AllocationProductOption & {
  businessUnitId: string | null;
};

type Props = {
  branches: HandoverBranchOption[];
  products: HandoverProductOption[];
  /** Pilihan penerima; hanya diisi di layar dapur. */
  recipients?: { id: string; name: string }[];
  kitchenStock?: Record<
    string,
    { qtyRemaining: number; oldestBatchDate: string }
  >;
  /** Catatan yang jumlahnya sedang diperbaiki. */
  handover?: HandoverRow;
  /** Isian awal catatan baru, mis. dari permintaan gerobak. */
  initial?: {
    branchId: string;
    items: { productId: string; qty: number }[];
    note?: string | null;
  };
  /** Catatan lain yang belum dipakai; diisi di layar staff. */
  activeHandovers?: ActiveHandover[];
  userId?: string;
  /** Jadwal cabang: milik staff ini, atau semua staff di layar dapur. */
  schedules?: HandoverSchedule[];
  submitLabel: string;
  onSaved: () => void;
  onCancel?: () => void;
  onBranchChange?: (branchId: string) => void;
};

/** Isian cabang, penerima, dan jumlah barang yang dibawa dari dapur. */
export function HandoverEditor({
  branches,
  products,
  recipients,
  kitchenStock,
  handover,
  initial,
  activeHandovers,
  userId,
  schedules = [],
  submitLabel,
  onSaved,
  onCancel,
  onBranchChange,
}: Props) {
  const router = useRouter();
  /** Satu-satunya yang dijadwalkan di cabang itu; kalau berdua, dipilih sendiri. */
  function scheduledRecipient(targetId: string) {
    const people = schedules.filter(
      (row) =>
        row.branchId === targetId &&
        !row.isTraining &&
        recipients?.some((person) => person.id === row.staffId),
    );
    return people.length === 1 ? people[0].staffId : "";
  }
  const ownSchedule = recipients
    ? undefined
    : schedules.find(
        (row) =>
          row.staffId === userId &&
          branches.some((option) => option.id === row.branchId),
      );
  const [branchId, setBranchId] = useState(
    handover?.branchId ??
      initial?.branchId ??
      ownSchedule?.branchId ??
      (branches.length === 1 ? branches[0].id : ""),
  );
  const [recipientId, setRecipientId] = useState(() =>
    scheduledRecipient(initial?.branchId ?? ""),
  );
  const [moving, setMoving] = useState(false);
  const [moveReason, setMoveReason] = useState("");
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (handover?.items ?? initial?.items ?? []).map((item) => [item.productId, item.qty]),
    ),
  );
  const [note, setNote] = useState(handover?.note ?? initial?.note ?? "");
  const [agreedId, setAgreedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const branch = branches.find((option) => option.id === branchId);
  const followsSchedule =
    ownSchedule !== undefined && ownSchedule.branchId === branchId;
  const moved = ownSchedule !== undefined && branchId !== "" && !followsSchedule;
  const recipientSchedule = schedules.find(
    (row) => row.staffId === (handover?.recipientId ?? recipientId),
  );
  const recipientBranch =
    recipients && branchId && recipientSchedule?.branchId !== branchId
      ? branches.find((option) => option.id === recipientSchedule?.branchId)
      : undefined;
  const available = useMemo(
    () => filterProductsForBusinessUnit(products, branch?.businessUnitId ?? null),
    [products, branch?.businessUnitId],
  );
  const items = available
    .filter((product) => (qty[product.id] ?? 0) > 0)
    .map((product) => ({ productId: product.id, qty: qty[product.id] }));
  const total = items.reduce((sum, item) => sum + item.qty, 0);
  const askRecipient = Boolean(recipients) && !handover;
  // Barang yang sama tidak boleh tercatat dua kali: catatan lama diganti.
  const replaced = handover
    ? []
    : (activeHandovers ?? []).filter(
        (row) => row.branchId === branchId || row.recipientId === userId,
      );
  const others = replaced.find((row) => row.recipientId !== userId);

  async function save() {
    if (saving) return;
    if (!branchId) return setError("Pilih cabang tujuan barang.");
    if (askRecipient && !recipientId) {
      return setError("Pilih staff yang membawa barang.");
    }
    if (moved && !moveReason) return setError("Pilih alasan pindah cabang.");
    if (items.length === 0) return setError("Isi jumlah minimal satu barang.");
    if (others && agreedId !== others.id) {
      return setError(
        `Centang dulu bila kamu menggantikan ${others.recipientName}.`,
      );
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(
      handover ? `/api/handovers/${handover.id}/revise` : "/api/handovers",
      {
        method: "POST",
        json: {
          branchId,
          items,
          note: note.trim() || undefined,
          ...(moved ? { moveReason } : {}),
          ...(handover ? { version: handover.version } : {}),
          ...(askRecipient ? { recipientId } : {}),
          ...(replaced.length > 0
            ? { replaceIds: replaced.map((row) => row.id) }
            : {}),
        },
      },
    );
    setSaving(false);
    if (!result.ok) {
      // Mis. orang lain baru saja mencatat barang cabang ini.
      if (result.status === 409) router.refresh();
      return setError(result.error);
    }
    onSaved();
  }

  return (
    <div className="space-y-4">
      {followsSchedule && !moving ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-leaf/25 bg-leaf-soft px-3.5 py-3">
          <div className="min-w-0">
            <p className="text-xs text-[#4f7d67]">Cabang sesuai jadwalmu</p>
            <p className="truncate font-display text-base font-bold text-ink">
              {branch?.name}
            </p>
          </div>
          <Button variant="secondary" onClick={() => setMoving(true)}>
            Saya di cabang lain
          </Button>
        </div>
      ) : (
        <Field label="Cabang" htmlFor="handover-branch" required>
          <Select
            id="handover-branch"
            value={branchId}
            onChange={(event) => {
              setBranchId(event.target.value);
              onBranchChange?.(event.target.value);
              // Penerima mengikuti jadwal cabang, dan tetap bisa diganti.
              const scheduled = scheduledRecipient(event.target.value);
              if (askRecipient && scheduled) setRecipientId(scheduled);
            }}
          >
            <option value="">Pilih cabang…</option>
            {branches.map((option) => (
              <option key={option.id} value={option.id}>
                {option.name} — {option.businessUnitName}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {!recipients && branch?.openTime ? (
        <p className="text-sm text-muted-foreground">
          Buka jam {formatClock(branch.openTime)}. Absen masuk paling lambat{" "}
          <b className="text-ink">
            {formatClock(
              lateLimit(branch.openTime, branch.lateToleranceMin ?? 0),
            )}
          </b>
          .
        </p>
      ) : null}
      {moved ? (
        <Field
          label="Alasan pindah cabang"
          htmlFor="handover-move-reason"
          hint="Admin dikabari. Kamu bisa langsung lanjut."
          required
        >
          <Select
            id="handover-move-reason"
            value={moveReason}
            onChange={(event) => setMoveReason(event.target.value)}
          >
            <option value="">Pilih alasan…</option>
            {MOVE_REASONS.map((reason) => (
              <option key={reason} value={reason}>
                {reason}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {askRecipient ? (
        <Field label="Dibawa oleh" htmlFor="handover-recipient" required>
          <Select
            id="handover-recipient"
            value={recipientId}
            onChange={(event) => setRecipientId(event.target.value)}
          >
            <option value="">Pilih staff…</option>
            {recipients?.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {recipientBranch ? (
        <p className="rounded-xl border border-sun/40 bg-sun-soft px-3.5 py-3 text-sm leading-relaxed text-ink">
          Menurut jadwal, orang ini di {recipientBranch.name}. Kalau disimpan,
          jadwalnya hari itu ikut pindah ke {branch?.name}.
        </p>
      ) : null}
      <div>
        <p className="mb-2 text-sm font-semibold text-ink">
          Barang yang dibawa
        </p>
        {branch ? (
          <ProductQtyEditor
            products={available}
            qty={qty}
            onQtyChange={(productId, value) =>
              setQty((current) => ({ ...current, [productId]: value }))
            }
            kitchenStock={kitchenStock}
          />
        ) : (
          <p className="rounded-xl border border-dashed border-line bg-[#fffaf3] px-4 py-5 text-center text-sm text-muted-foreground">
            Pilih cabang dulu agar daftar barangnya sesuai.
          </p>
        )}
      </div>
      <Field label="Catatan" htmlFor="handover-note" optional>
        <Textarea
          id="handover-note"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          maxLength={300}
        />
      </Field>
      {others ? (
        <label className="flex items-start gap-3 rounded-xl border border-sun/40 bg-sun-soft px-3.5 py-3 text-sm leading-relaxed text-ink">
          <input
            type="checkbox"
            checked={agreedId === others.id}
            onChange={(event) =>
              setAgreedId(event.target.checked ? others.id : null)
            }
            className="mt-0.5 size-5 shrink-0 accent-brand"
          />
          <span>
            Barang {others.branchName} sudah dicatat untuk{" "}
            <b>{others.recipientName}</b>. Kalau kalian berangkat bersama, cukup{" "}
            {others.recipientName} yang membuka shift. Centang hanya bila kamu
            menggantikan {others.recipientName}; catatan lamanya dibatalkan.
          </span>
        </label>
      ) : replaced.length > 0 ? (
        <p className="rounded-xl border border-sun/40 bg-sun-soft px-3.5 py-3 text-sm leading-relaxed text-ink">
          Catatan ini menggantikan catatanmu yang lama. Stok yang sudah terpotong
          dikembalikan, lalu dapur mengecek jumlah yang baru.
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-berry/15 bg-berry-soft px-3.5 py-3 text-sm text-berry"
        >
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row-reverse">
        <Button onClick={save} loading={saving} size="lg" className="flex-1">
          {submitLabel}
          {total > 0 ? ` (${formatNumber(total)} pcs)` : ""}
        </Button>
        {onCancel ? (
          <Button
            variant="secondary"
            size="lg"
            onClick={onCancel}
            disabled={saving}
          >
            Kembali
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Daftar barang dan jumlahnya, dibaca kedua pihak sebelum menyetujui. */
export function HandoverItems({ items }: { items: HandoverRow["items"] }) {
  return (
    <ul className="divide-y divide-line/70">
      {items.map((item) => (
        <li
          key={item.productId}
          className="flex items-center justify-between gap-3 py-2.5 text-sm"
        >
          <span className="min-w-0 truncate font-semibold text-ink">
            {item.productName}
          </span>
          <span className="shrink-0 text-base font-bold text-ink">
            {formatNumber(item.qty)} pcs
          </span>
        </li>
      ))}
    </ul>
  );
}
