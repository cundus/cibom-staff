"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CirclePlus, CookingPot, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatDate, formatNumber, formatRupiah } from "@/lib/format";
import type { DoughResult, DoughRow } from "@/queries/doughs";

type Choice = { id: string; name: string; hint?: string };

type Form = {
  id?: string;
  name: string;
  notes: string;
  isActive: boolean;
  materialIds: string[];
  productIds: string[];
};

const emptyForm: Form = {
  name: "",
  notes: "",
  isActive: true,
  materialIds: [],
  productIds: [],
};

function ChoiceList({
  title,
  help,
  choices,
  selected,
  error,
  onToggle,
}: {
  title: string;
  help: string;
  choices: Choice[];
  selected: string[];
  error?: string;
  onToggle: (id: string) => void;
}) {
  return (
    <fieldset className="rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
      <legend className="sr-only">{title}</legend>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
        {help}
      </p>
      <div className="mt-2 max-h-52 divide-y divide-line/70 overflow-y-auto">
        {choices.map((choice) => (
          <label
            key={choice.id}
            className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm text-ink"
          >
            <input
              type="checkbox"
              checked={selected.includes(choice.id)}
              onChange={() => onToggle(choice.id)}
              className="size-5 shrink-0 accent-[#c05621]"
            />
            <span className="min-w-0 truncate font-semibold">{choice.name}</span>
            {choice.hint ? (
              <span className="shrink-0 text-xs text-muted-foreground">
                {choice.hint}
              </span>
            ) : null}
          </label>
        ))}
      </div>
      {error ? <p className="field-error">{error}</p> : null}
    </fieldset>
  );
}

function LatestResult({ result }: { result?: DoughResult }) {
  if (!result) return null;
  return (
    <p className="text-xs leading-relaxed text-muted-foreground">
      Terakhir {formatDate(result.productionDate)}:{" "}
      jadi {formatNumber(result.portions)} porsi ·{" "}
      <strong className="text-ink">
        HPP {formatRupiah(Math.round(result.totalCost / result.portions))} / porsi
      </strong>
    </p>
  );
}

export function DoughManager({
  doughs,
  results,
  materials,
  products,
}: {
  doughs: DoughRow[];
  /** Kosong bila pengguna tidak boleh melihat HPP. */
  results: DoughResult[];
  materials: Choice[];
  products: Choice[];
}) {
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function open(dough?: DoughRow) {
    setFields({});
    setError(null);
    setForm(
      dough
        ? {
            id: dough.id,
            name: dough.name,
            notes: dough.notes ?? "",
            isActive: dough.isActive,
            materialIds: dough.materials.map((item) => item.id),
            productIds: dough.products.map((item) => item.id),
          }
        : emptyForm,
    );
  }

  function toggle(key: "materialIds" | "productIds", id: string) {
    setForm((current) =>
      current
        ? {
            ...current,
            [key]: current[key].includes(id)
              ? current[key].filter((item) => item !== id)
              : [...current[key], id],
          }
        : current,
    );
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!form || saving) return;
    setSaving(true);
    setFields({});
    setError(null);
    const result = await apiRequest("/api/admin/doughs", {
      method: "POST",
      json: form,
    });
    setSaving(false);
    if (!result.ok) {
      setFields(result.fields ?? {});
      setError(result.error);
      return;
    }
    toast.success("Adonan disimpan.");
    setForm(null);
    router.refresh();
  }

  const productChoices = products.map((product) => {
    const owner = doughs.find(
      (dough) =>
        dough.id !== form?.id &&
        dough.products.some((item) => item.id === product.id),
    );
    return owner ? { ...product, hint: `di ${owner.name}` } : product;
  });

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <CookingPot className="size-3.5" />
            Produksi
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Atur adonan
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Tentukan nama adonan, dipakai untuk menu apa saja, dan apa saja
            bahannya. Takaran ditulis dapur setiap kali membuat.
          </p>
        </div>
        <Button
          size="sm"
          className="min-h-11 w-fit text-sm sm:min-h-9"
          onClick={() => open()}
        >
          <CirclePlus className="size-4" />
          Buat adonan baru
        </Button>
      </div>

      {doughs.length === 0 ? (
        <EmptyState
          icon={<CookingPot className="size-5" />}
          title="Belum ada adonan"
          description="Buat adonan pertama, lalu dapur bisa mencatatnya di Ruang produksi."
        />
      ) : (
        <ul className="space-y-3">
          {doughs.map((dough) => (
            <li
              key={dough.id}
              className="card flex items-start justify-between gap-3 p-4 sm:p-5"
            >
              <div className="min-w-0 space-y-1">
                <p className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-ink">
                  {dough.name}
                  {dough.isActive ? null : <Badge tone="neutral">Nonaktif</Badge>}
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Untuk menu:{" "}
                  <strong className="text-ink">
                    {dough.products.map((item) => item.name).join(", ") || "—"}
                  </strong>
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Bahan: {dough.materials.map((item) => item.name).join(", ") || "—"}
                </p>
                <LatestResult
                  result={results.find((item) => item.doughId === dough.id)}
                />
                {dough.notes ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {dough.notes}
                  </p>
                ) : null}
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="shrink-0"
                aria-label={`Ubah ${dough.name}`}
                onClick={() => open(dough)}
              >
                <Pencil className="size-4" />
                Ubah
              </Button>
            </li>
          ))}
        </ul>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => {
          if (!saving) setForm(null);
        }}
        title={form?.id ? "Ubah adonan" : "Buat adonan baru"}
        size="lg"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setForm(null)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="dough-form"
              className="flex-1"
              loading={saving}
            >
              Simpan adonan
            </Button>
          </div>
        }
      >
        {form ? (
          <form id="dough-form" onSubmit={submit} className="space-y-4">
            <Field
              label="Nama adonan"
              htmlFor="dough-name"
              required
              error={fields.name}
            >
              <Input
                id="dough-name"
                value={form.name}
                onChange={(event) =>
                  setForm({ ...form, name: event.target.value })
                }
                placeholder="mis. Adonan Cimol"
                maxLength={80}
              />
            </Field>
            <ChoiceList
              title="Untuk menu apa saja"
              help="Satu menu hanya bisa masuk satu adonan."
              choices={productChoices}
              selected={form.productIds}
              error={fields.productIds}
              onToggle={(id) => toggle("productIds", id)}
            />
            <ChoiceList
              title="Bahan di dalamnya"
              help="Diambil dari menu Data barang, khusus barang dapur. Bila belum ada, tambahkan dulu di sana. Air tidak perlu."
              choices={materials}
              selected={form.materialIds}
              error={fields.materialIds}
              onToggle={(id) => toggle("materialIds", id)}
            />
            <Field
              label="Catatan"
              htmlFor="dough-notes"
              optional
              error={fields.notes}
            >
              <Input
                id="dough-notes"
                value={form.notes}
                onChange={(event) =>
                  setForm({ ...form, notes: event.target.value })
                }
                maxLength={300}
              />
            </Field>
            {form.id ? (
              <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(event) =>
                    setForm({ ...form, isActive: event.target.checked })
                  }
                  className="size-5 shrink-0 accent-[#c05621]"
                />
                Adonan masih dipakai
              </label>
            ) : null}
            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm text-berry"
              >
                <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}
          </form>
        ) : null}
      </Modal>
    </div>
  );
}
