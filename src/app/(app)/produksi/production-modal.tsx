"use client";

import { useState } from "react";
import { CircleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatNumber, formatRupiah } from "@/lib/format";
import { parseUsageInput } from "@/lib/inventory";
import type { DoughRow } from "@/queries/doughs";
import type {
  ProductionFormMaterial,
  ProductionFormProduct,
} from "@/queries/production-batches";

type InputUnit = "kg" | "base";
type Line = { rawMaterialId: string; qty: string; unit: InputUnit };
type Output = { good: string; rejected: string };

/** Kosong berarti nol; `null` berarti tulisannya bukan bilangan bulat. */
function parseCount(text: string) {
  const value = text.trim();
  if (!value) return 0;
  return /^\d+$/.test(value) ? Number(value) : null;
}

export function ProductionModal({
  doughs,
  plainProducts,
  materials,
  canViewCosts,
  today,
  onClose,
  onSaved,
}: {
  doughs: DoughRow[];
  /** Menu yang belum masuk adonan; hanya jumlah jadinya yang dicatat. */
  plainProducts: ProductionFormProduct[];
  materials: ProductionFormMaterial[];
  canViewCosts: boolean;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const materialById = new Map(materials.map((item) => [item.id, item]));

  function newLine(rawMaterialId: string): Line {
    const material = materialById.get(rawMaterialId);
    // Yang dibeli per kilo diisi kg; yang per bungkus (garam, Sasa) per gram.
    const inKg =
      material?.usageUnit === "gram" && material.purchaseUnit === "kg";
    return { rawMaterialId, qty: "", unit: inKg ? "kg" : "base" };
  }
  function linesFor(dough: DoughRow | undefined) {
    return (dough?.materials ?? [])
      .filter((item) => materialById.has(item.id))
      .map((item) => newLine(item.id));
  }

  const only = doughs.length === 1 ? doughs[0] : undefined;
  // Berisi id adonan, atau id menu yang belum masuk adonan.
  const [chosenId, setChosenId] = useState(only?.id ?? "");
  const [date, setDate] = useState(today);
  const [lines, setLines] = useState<Line[]>(() => linesFor(only));
  const [outputs, setOutputs] = useState<Record<string, Output>>({});
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dough = doughs.find((item) => item.id === chosenId);
  const plain = plainProducts.find((item) => item.id === chosenId);
  const menus = dough?.products ?? (plain ? [plain] : []);
  const counts = menus.map((product) => ({
    product,
    good: parseCount(outputs[product.id]?.good ?? ""),
    rejected: parseCount(outputs[product.id]?.rejected ?? ""),
  }));
  const portions = counts.reduce((sum, item) => sum + (item.good ?? 0), 0);
  const usedLines = lines.flatMap((line) => {
    const material = materialById.get(line.rawMaterialId);
    const qty = parseUsageInput(line.qty, line.unit);
    return material && qty
      ? [{ material, cost: Math.round((qty * (material.avgUnitCostCents ?? 0)) / 100) }]
      : [];
  });
  const totalCost = usedLines.reduce((sum, line) => sum + line.cost, 0);
  // Bahan tanpa harga membuat HPP terlihat lebih murah dari sebenarnya.
  const unpriced = usedLines.filter((line) => !line.material.avgUnitCostCents);
  const unusedMaterials = materials.filter(
    (material) => !lines.some((line) => line.rawMaterialId === material.id),
  );

  function choose(id: string) {
    setChosenId(id);
    setLines(linesFor(doughs.find((item) => item.id === id)));
    setOutputs({});
    setError(null);
  }

  function patchLine(id: string, patch: Partial<Line>) {
    setLines((current) =>
      current.map((line) =>
        line.rawMaterialId === id ? { ...line, ...patch } : line,
      ),
    );
  }

  function patchOutput(id: string, patch: Partial<Output>) {
    setOutputs((current) => ({
      ...current,
      [id]: { ...(current[id] ?? { good: "", rejected: "" }), ...patch },
    }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (!dough && !plain) return setError("Pilih yang dibuat.");

    const used: { rawMaterialId: string; qtyUsed: number }[] = [];
    for (const line of lines) {
      if (!line.qty.trim()) continue;
      const material = materialById.get(line.rawMaterialId)!;
      const qtyUsed = parseUsageInput(line.qty, line.unit);
      if (qtyUsed === null) {
        return setError(`Jumlah ${material.name} belum benar.`);
      }
      if (qtyUsed > material.stockQty) {
        return setError(
          `Stok dapur ${material.name} tidak cukup. Minta barang ke gudang dulu.`,
        );
      }
      used.push({ rawMaterialId: line.rawMaterialId, qtyUsed });
    }
    if (dough && used.length === 0) {
      return setError("Isi minimal satu bahan yang dipakai.");
    }
    for (const { product, good, rejected } of counts) {
      if (good === null || rejected === null) {
        return setError(`Jumlah ${product.name} harus bilangan bulat.`);
      }
      if (good === 0 && rejected > 0) {
        return setError(
          `${product.name} hanya berisi jumlah gagal. Isi juga jumlah porsi yang jadi.`,
        );
      }
    }
    if (portions === 0) return setError("Isi jumlah porsi yang jadi.");

    setSaving(true);
    setError(null);
    const common = { productionDate: date, note: note.trim() || undefined };
    const made = counts
      .filter((item) => item.good)
      .map((item) => ({
        productId: item.product.id,
        qtyProduced: item.good,
        qtyRejected: item.rejected,
      }));
    const result = dough
      ? await apiRequest("/api/production/doughs", {
          method: "POST",
          json: {
            ...common,
            doughId: dough.id,
            materials: used,
            outputs: made,
          },
        })
      : await apiRequest("/api/production/batches", {
          method: "POST",
          json: { ...common, ...made[0], materials: [] },
        });
    setSaving(false);
    if (!result.ok) return setError(result.error);

    toast.success(`${(dough ?? plain)!.name} dicatat, jadi ${formatNumber(portions)} porsi.`);
    onSaved();
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title="Catat produksi"
      description="Tulis berat bahan yang dipakai, lalu hasilnya."
      size="lg"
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
            form="dough-batch-form"
            className="flex-1"
            loading={saving}
          >
            Simpan
          </Button>
        </div>
      }
    >
      <form id="dough-batch-form" onSubmit={submit} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Yang dibuat" htmlFor="dough-id" required>
            <Select
              id="dough-id"
              value={chosenId}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">Pilih</option>
              {doughs.length > 0 ? (
                <optgroup label="Adonan">
                  {doughs.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
              {plainProducts.length > 0 ? (
                <optgroup label="Belum masuk adonan">
                  {plainProducts.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>
          </Field>
          <Field label="Tanggal" htmlFor="dough-date" required>
            <Input
              id="dough-date"
              type="date"
              value={date}
              max={today}
              required
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
        </div>

        {plain ? (
          <p className="rounded-xl border border-sun-soft bg-sun-soft/60 px-3 py-2.5 text-xs leading-relaxed text-[#8a6107]">
            {plain.name} belum masuk adonan, jadi hanya jumlahnya yang dicatat.
            Stok bahan tidak berkurang dan HPP tidak dihitung.
          </p>
        ) : null}

        {dough ? (
          <>
            <section className="space-y-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">
                  1. Bahan yang dipakai
                </h3>
                <p className="text-xs text-muted-foreground">
                  Kosongkan bahan yang tidak dipakai. Air tidak perlu ditulis.
                </p>
              </div>
              <div className="divide-y divide-line/70 rounded-xl border border-line bg-white px-3">
                {lines.map((line) => {
                  const material = materialById.get(line.rawMaterialId)!;
                  const qtyUsed = parseUsageInput(line.qty, line.unit);
                  const short = (qtyUsed ?? 0) > material.stockQty;
                  const inputId = `dough-material-${material.id}`;
                  return (
                    <div key={material.id} className="py-2.5">
                      <div className="flex items-center gap-2">
                        <label htmlFor={inputId} className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold break-words text-ink">
                            {material.name}
                          </span>
                          <span
                            className={
                              short
                                ? "block text-xs font-semibold text-berry"
                                : "block text-xs text-muted-foreground"
                            }
                          >
                            {short ? "Stok kurang, ada " : "Stok dapur "}
                            {formatNumber(material.stockQty)}{" "}
                            {material.usageUnit}
                          </span>
                        </label>
                        <Input
                          id={inputId}
                          inputMode={line.unit === "kg" ? "decimal" : "numeric"}
                          autoComplete="off"
                          value={line.qty}
                          onChange={(event) =>
                            patchLine(material.id, { qty: event.target.value })
                          }
                          className="w-24 shrink-0 text-right"
                        />
                        {material.usageUnit === "gram" ? (
                          <div className="w-[88px] shrink-0">
                            <Select
                              aria-label={`Satuan ${material.name}`}
                              value={line.unit}
                              onChange={(event) =>
                                patchLine(material.id, {
                                  unit: event.target.value as InputUnit,
                                })
                              }
                              className="pr-7 pl-2.5"
                            >
                              <option value="kg">kg</option>
                              <option value="base">gram</option>
                            </Select>
                          </div>
                        ) : (
                          <span className="w-[88px] shrink-0 pl-2.5 text-sm text-muted-foreground">
                            {material.usageUnit}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              {unusedMaterials.length > 0 ? (
                <Select
                  aria-label="Tambah bahan lain"
                  value=""
                  onChange={(event) => {
                    const id = event.target.value;
                    if (id) setLines((current) => [...current, newLine(id)]);
                  }}
                >
                  <option value="">+ Tambah bahan lain</option>
                  {unusedMaterials.map((material) => (
                    <option key={material.id} value={material.id}>
                      {material.name}
                    </option>
                  ))}
                </Select>
              ) : null}
            </section>

          </>
        ) : null}

        {menus.length > 0 ? (
          <>
            <section className="space-y-2">
              <h3 className="text-sm font-semibold text-ink">
                {dough ? "2. " : ""}Jadi berapa porsi?
              </h3>
              <div className="divide-y divide-line/70 rounded-xl border border-line bg-white px-3">
                {counts.map(({ product }) => (
                  <div
                    key={product.id}
                    className="flex items-end gap-2 py-2.5"
                  >
                    <p className="min-w-0 flex-1 self-center text-sm font-semibold break-words text-ink">
                      {product.name}
                    </p>
                    {(["good", "rejected"] as const).map((key) => (
                      <label key={key} className="w-24 shrink-0">
                        <span className="mb-1 block text-xs text-muted-foreground">
                          {key === "good" ? "Porsi jadi" : "Gagal"}
                        </span>
                        <Input
                          inputMode="numeric"
                          autoComplete="off"
                          aria-label={`${product.name} ${key === "good" ? "porsi jadi" : "gagal"}`}
                          value={outputs[product.id]?.[key] ?? ""}
                          onChange={(event) =>
                            patchOutput(product.id, {
                              [key]: event.target.value,
                            })
                          }
                          className="text-right"
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              {portions > 0 ? (
                <p className="rounded-xl bg-leaf-soft px-3 py-2 text-sm font-semibold text-leaf">
                  Total jadi {formatNumber(portions)} porsi
                </p>
              ) : null}
            </section>

            {canViewCosts && usedLines.length > 0 ? (
              <div className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="text-muted-foreground">
                    Total biaya bahan
                  </span>
                  <strong className="text-ink">{formatRupiah(totalCost)}</strong>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-ink">
                    HPP per porsi
                  </span>
                  <strong className="font-display text-xl text-brand">
                    {portions > 0
                      ? formatRupiah(Math.round(totalCost / portions))
                      : "Isi jumlah porsi"}
                  </strong>
                </div>
                {unpriced.length > 0 ? (
                  <p className="mt-2 text-xs font-semibold text-berry">
                    Belum ada harga:{" "}
                    {unpriced.map((line) => line.material.name).join(", ")}. HPP
                    belum lengkap.
                  </p>
                ) : null}
              </div>
            ) : null}

            <Field label="Catatan" htmlFor="dough-note" optional>
              <Textarea
                id="dough-note"
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={300}
                className="min-h-[64px]"
              />
            </Field>
          </>
        ) : null}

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
  );
}
