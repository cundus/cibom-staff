"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, PackageCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDateTime } from "@/lib/format";
import {
  formatOutletQty,
  outletQtyText,
  outletUnit,
  parseOutletQty,
} from "@/lib/inventory";
import type { IncomingOutletDelivery } from "@/queries/outlet-requests";

/** Hasil cek satu kiriman; `choice` kosong berarti staff belum menjawab. */
export type DeliveryCheck = {
  choice: "MATCH" | "DIFFERENT" | "LATER" | null;
  qty: Record<string, string>;
  note: string;
};

export const EMPTY_DELIVERY_CHECK: DeliveryCheck = {
  choice: null,
  qty: {},
  note: "",
};

type DeliveryItem = IncomingOutletDelivery["items"][number];

function qtyText(check: DeliveryCheck, item: DeliveryItem) {
  return (
    check.qty[item.id] ?? outletQtyText(item.sentQty, outletUnit(item).factor)
  );
}

/**
 * Ubah hasil cek menjadi payload API. `payload` kosong bila barangnya belum
 * sampai; `error` terisi bila staff belum menjawab atau jumlahnya salah.
 */
export function readDeliveryCheck(
  delivery: IncomingOutletDelivery,
  check: DeliveryCheck,
) {
  if (!check.choice) {
    return { error: "Cek dulu barang pendukung dari gudang." };
  }
  if (check.choice === "LATER") return {};

  const items: { itemId: string; receivedQty: number }[] = [];
  for (const item of delivery.items) {
    const receivedQty =
      check.choice === "MATCH"
        ? item.sentQty
        : parseOutletQty(qtyText(check, item), outletUnit(item).factor);
    if (receivedQty === null) {
      return {
        error: `Jumlah ${item.name} belum benar. Isi 0 bila tidak ada.`,
      };
    }
    items.push({ itemId: item.id, receivedQty });
  }
  return {
    payload: {
      requestId: delivery.id,
      note: check.note.trim() || undefined,
      items,
    },
  };
}

/** Kartu cek barang pendukung: sesuai, ada selisih, atau belum sampai. */
export function OutletDeliveryCheck({
  delivery,
  check,
  onChange,
  allowLater,
}: {
  delivery: IncomingOutletDelivery;
  check: DeliveryCheck;
  onChange: (check: DeliveryCheck) => void;
  /** Tampilkan pilihan "Belum sampai" (hanya saat buka shift). */
  allowLater: boolean;
}) {
  const counting = check.choice === "DIFFERENT";
  const choices = [
    { value: "MATCH", label: "Semua sesuai" },
    { value: "DIFFERENT", label: "Ada selisih" },
    ...(allowLater
      ? [{ value: "LATER", label: "Barang belum sampai" } as const]
      : []),
  ] as const;

  return (
    <div className="space-y-3">
      <p className="text-xs leading-relaxed text-muted-foreground">
        {delivery.handledAt
          ? `Dikirim ${formatDateTime(delivery.handledAt)}.`
          : null}{" "}
        {delivery.handleNote ? `Catatan gudang: ${delivery.handleNote}` : null}
      </p>
      <ul className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-white">
        {delivery.items.map((item) => {
          const unit = outletUnit(item);
          return (
            <li
              key={item.id}
              className="flex items-center justify-between gap-3 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-semibold break-words text-ink">
                  {item.name}
                </p>
                {counting ? (
                  <p className="text-xs text-muted-foreground">
                    Dikirim {formatOutletQty(item.sentQty, item)}
                  </p>
                ) : null}
              </div>
              {counting ? (
                <label className="flex shrink-0 items-center gap-2">
                  <Input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={`Jumlah ${item.name} yang diterima`}
                    value={qtyText(check, item)}
                    onChange={(event) =>
                      onChange({
                        ...check,
                        qty: {
                          ...check.qty,
                          [item.id]: event.target.value.replace(/[^\d.,]/g, ""),
                        },
                      })
                    }
                    className="h-11 w-20 px-2 text-right"
                  />
                  <span className="text-xs text-muted-foreground">
                    {unit.label}
                  </span>
                </label>
              ) : (
                <span className="shrink-0 text-sm font-bold text-ink">
                  {formatOutletQty(item.sentQty, item)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <div
        role="radiogroup"
        aria-label="Hasil cek barang"
        className="grid grid-cols-2 gap-2"
      >
        {choices.map((choice) => {
          const active = check.choice === choice.value;
          return (
            <button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange({ ...check, choice: choice.value })}
              className={cn(
                "min-h-11 rounded-xl border px-3 text-sm font-semibold transition",
                choice.value === "LATER" && "col-span-2",
                active
                  ? "border-brand bg-brand-soft text-brand-dark"
                  : "border-line bg-white text-[#776454] hover:border-[#d8c5b4]",
              )}
            >
              {choice.label}
            </button>
          );
        })}
      </div>
      {counting ? (
        <Input
          aria-label="Catatan selisih barang"
          value={check.note}
          onChange={(event) => onChange({ ...check, note: event.target.value })}
          maxLength={300}
          placeholder="Catatan selisih, mis. plastik sobek 1 pak"
          className="min-h-11"
        />
      ) : null}
    </div>
  );
}

/** Kiriman yang datang setelah shift dibuka; tampil di beranda staff. */
export function IncomingDeliveryCard({
  delivery,
}: {
  delivery: IncomingOutletDelivery;
}) {
  const router = useRouter();
  const [check, setCheck] = useState(EMPTY_DELIVERY_CHECK);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    const result = readDeliveryCheck(delivery, check);
    if (!result.payload) {
      setError(result.error ?? null);
      return;
    }
    setSaving(true);
    setError(null);
    const response = await apiRequest(
      `/api/outlet-requests/${delivery.id}/receive`,
      { method: "POST", json: result.payload },
    );
    setSaving(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    toast.success("Penerimaan barang tersimpan.");
    router.refresh();
  }

  return (
    <section className="card space-y-3 p-4 sm:p-5">
      <h2 className="flex items-center gap-2 font-display text-base font-bold text-ink">
        <PackageCheck className="size-4 text-brand" />
        Barang dari gudang belum dicek
      </h2>
      <OutletDeliveryCheck
        delivery={delivery}
        check={check}
        onChange={(next) => {
          setCheck(next);
          setError(null);
        }}
        allowLater={false}
      />
      {error ? (
        <p className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm text-berry">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
      <Button className="w-full" onClick={submit} loading={saving}>
        Simpan hasil cek
      </Button>
    </section>
  );
}
