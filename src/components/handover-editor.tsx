"use client";

import { useMemo, useState } from "react";
import { CircleAlert } from "lucide-react";
import {
  ProductQtyEditor,
  type AllocationProductOption,
} from "@/components/product-qty-editor";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { filterProductsForBusinessUnit } from "@/lib/business-units";
import { apiRequest } from "@/lib/client-api";
import { formatNumber } from "@/lib/format";
import type { HandoverRow } from "@/queries/handovers";

export type HandoverBranchOption = {
  id: string;
  name: string;
  businessUnitId: string;
  businessUnitName: string;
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
  submitLabel,
  onSaved,
  onCancel,
  onBranchChange,
}: Props) {
  const [branchId, setBranchId] = useState(
    handover?.branchId ?? (branches.length === 1 ? branches[0].id : ""),
  );
  const [recipientId, setRecipientId] = useState("");
  const [qty, setQty] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      (handover?.items ?? []).map((item) => [item.productId, item.qty]),
    ),
  );
  const [note, setNote] = useState(handover?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const branch = branches.find((option) => option.id === branchId);
  const available = useMemo(
    () => filterProductsForBusinessUnit(products, branch?.businessUnitId ?? null),
    [products, branch?.businessUnitId],
  );
  const items = available
    .filter((product) => (qty[product.id] ?? 0) > 0)
    .map((product) => ({ productId: product.id, qty: qty[product.id] }));
  const total = items.reduce((sum, item) => sum + item.qty, 0);
  const askRecipient = Boolean(recipients) && !handover;

  async function save() {
    if (saving) return;
    if (!branchId) return setError("Pilih cabang tujuan barang.");
    if (askRecipient && !recipientId) {
      return setError("Pilih staff yang membawa barang.");
    }
    if (items.length === 0) return setError("Isi jumlah minimal satu barang.");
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
          ...(handover ? { version: handover.version } : {}),
          ...(askRecipient ? { recipientId } : {}),
        },
      },
    );
    setSaving(false);
    if (!result.ok) return setError(result.error);
    onSaved();
  }

  return (
    <div className="space-y-4">
      <Field label="Cabang" htmlFor="handover-branch" required>
        <Select
          id="handover-branch"
          value={branchId}
          onChange={(event) => {
            setBranchId(event.target.value);
            onBranchChange?.(event.target.value);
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
