"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CirclePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { MaterialPicker } from "@/components/material-picker";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatPackQty, parsePurchaseQty, toUsageQty } from "@/lib/inventory";
import type { KitchenMaterial } from "@/queries/kitchen-requests";

/** Jumlah yang diketik beserta satuannya: satuan beli (kg) atau hitung (gram). */
type Line = { rawMaterialId: string; text: string; inPurchaseUnit: boolean };

/** Jumlah dalam satuan hitung; `null` bila kosong atau belum benar. */
function readQty(line: Line, material: KitchenMaterial): number | null {
  const qty = parsePurchaseQty(line.text);
  if (qty === null) return null;
  return toUsageQty(qty, line.inPurchaseUnit ? material.conversionFactor : 1);
}

export function RecordKitchenUsageButton({
  materials,
}: {
  materials: KitchenMaterial[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button className="w-full sm:w-auto" onClick={() => setOpen(true)}>
        <CirclePlus className="size-4" />
        Catat barang dipakai
      </Button>
      {open ? (
        <UsageModal
          materials={materials}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            router.refresh();
          }}
        />
      ) : null}
    </>
  );
}

function UsageModal({
  materials,
  onClose,
  onSaved,
}: {
  materials: KitchenMaterial[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const materialById = new Map(materials.map((item) => [item.id, item]));

  function patchLine(id: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) =>
        line.rawMaterialId === id ? { ...line, ...patch } : line,
      ),
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (lines.length === 0) return setError("Pilih minimal satu barang.");
    const items: { rawMaterialId: string; qty: number }[] = [];
    for (const line of lines) {
      const material = materialById.get(line.rawMaterialId)!;
      const qty = readQty(line, material);
      if (!qty) {
        return setError(
          `Jumlah ${material.name} belum benar. Contoh: 2 atau 2,5.`,
        );
      }
      items.push({ rawMaterialId: material.id, qty });
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest("/api/production/requests", {
      method: "POST",
      json: { note, items },
    });
    setSaving(false);
    if (!result.ok) return setError(result.error);
    toast.success("Dicatat. Stok gudang sudah berkurang.");
    onSaved();
  }

  return (
    <>
      <Modal
        open
        onClose={() => {
          if (!saving && !picking) onClose();
        }}
        title="Catat barang dipakai"
        description="Stok gudang langsung berkurang setelah disimpan."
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
              form="kitchen-usage-form"
              className="flex-1"
              loading={saving}
            >
              Simpan
            </Button>
          </div>
        }
      >
        <form id="kitchen-usage-form" onSubmit={submit} className="space-y-4">
          <div className="space-y-2.5">
            {lines.map((line) => {
              const material = materialById.get(line.rawMaterialId)!;
              const remaining =
                material.stockQty - (readQty(line, material) ?? 0);
              const inputId = `usage-qty-${material.id}`;
              return (
                <div
                  key={material.id}
                  className="rounded-xl border border-line bg-white p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <label htmlFor={inputId} className="min-w-0">
                      <span className="block text-sm font-semibold break-words text-ink">
                        {material.name}
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Stok {formatPackQty(material.stockQty, material)}
                      </span>
                    </label>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="min-h-11 shrink-0 text-berry hover:bg-berry-soft"
                      aria-label={`Hapus ${material.name}`}
                      onClick={() =>
                        setLines((current) =>
                          current.filter((item) => item !== line),
                        )
                      }
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                    <Input
                      id={inputId}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="Jumlah"
                      value={line.text}
                      onChange={(event) =>
                        patchLine(material.id, {
                          text: event.target.value.replace(/[^\d.,]/g, ""),
                        })
                      }
                    />
                    {material.conversionFactor > 1 ? (
                      <Select
                        aria-label={`Satuan ${material.name}`}
                        value={line.inPurchaseUnit ? "PURCHASE" : "USAGE"}
                        onChange={(event) =>
                          patchLine(material.id, {
                            inPurchaseUnit: event.target.value === "PURCHASE",
                          })
                        }
                      >
                        <option value="PURCHASE">{material.purchaseUnit}</option>
                        <option value="USAGE">{material.usageUnit}</option>
                      </Select>
                    ) : (
                      <p className="flex items-center text-sm text-muted-foreground">
                        {material.usageUnit}
                      </p>
                    )}
                  </div>
                  {remaining < 0 ? (
                    <p className="mt-2 text-xs font-semibold text-[#8a6107]">
                      Stok tercatat kurang, nanti jadi{" "}
                      {formatPackQty(remaining, material)}. Tetap bisa disimpan.
                    </p>
                  ) : null}
                  {material.hasPrice ? null : (
                    <p className="mt-2 text-xs font-semibold text-[#8a6107]">
                      Harganya belum diisi, jadi biayanya tercatat Rp 0.
                    </p>
                  )}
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

          <Field label="Catatan" htmlFor="usage-note" optional>
            <Textarea
              id="usage-note"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={300}
              className="min-h-[64px]"
            />
          </Field>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry"
            >
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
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
        detail={(material) => `Stok ${formatPackQty(material.stockQty, material)}`}
      />
    </>
  );
}

export function VoidKitchenUsageButton({ usageId }: { usageId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="text-berry hover:bg-berry-soft"
        onClick={() => setOpen(true)}
      >
        Batalkan
      </Button>
      <ReversalDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Batalkan catatan"
        warning="Barang dikembalikan ke stok gudang dan biayanya dihapus."
        reasonPlaceholder="mis. Salah mengisi jumlah"
        confirmLabel="Batalkan catatan"
        actionTone="danger"
        endpoint={`/api/production/requests/${usageId}/void`}
        method="POST"
        successMessage="Catatan dibatalkan dan stok sudah kembali."
        onSuccess={() => router.refresh()}
      />
    </>
  );
}
