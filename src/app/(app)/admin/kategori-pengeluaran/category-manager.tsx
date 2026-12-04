"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CirclePlus, Pencil, Tags } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { DEFAULT_EXPENSE_LIMIT } from "@/lib/expense-rules";
import { cn, formatRupiah } from "@/lib/format";
import type { ExpenseCategoryRow } from "@/queries";

type CategoryForm = {
  name: string;
  maxAmount: number;
  sortOrder: string;
  isActive: boolean;
  requireReceiptPhoto: boolean;
};

type CategoryResponse = {
  category: {
    id: string;
    name: string;
    maxAmount: number | null;
    isActive: boolean;
    sortOrder: number;
    requireReceiptPhoto: boolean;
  };
};

const emptyForm: CategoryForm = {
  name: "",
  maxAmount: 0,
  sortOrder: "",
  isActive: true,
  requireReceiptPhoto: false,
};

function sortCategories(rows: ExpenseCategoryRow[]) {
  return [...rows].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "id"),
  );
}

export function ExpenseCategoryManager({
  initialCategories,
}: {
  initialCategories: ExpenseCategoryRow[];
}) {
  const router = useRouter();
  const [categories, setCategories] = useState(initialCategories);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategoryRow | null>(null);
  const [form, setForm] = useState<CategoryForm>(emptyForm);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  function openEdit(category: ExpenseCategoryRow) {
    setEditing(category);
    setForm({
      name: category.name,
      maxAmount: category.maxAmount ?? 0,
      sortOrder: String(category.sortOrder),
      isActive: category.isActive,
      requireReceiptPhoto: category.requireReceiptPhoto,
    });
    setFields({});
    setError(null);
    setModalOpen(true);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setFields({});

    const sortOrder = form.sortOrder.trim() === "" ? undefined : Number(form.sortOrder);
    const payload: Record<string, unknown> = {
      name: form.name,
      maxAmount: form.maxAmount > 0 ? form.maxAmount : null,
      sortOrder,
      requireReceiptPhoto: form.requireReceiptPhoto,
    };
    if (editing) payload.isActive = form.isActive;

    const result = editing
      ? await apiRequest<CategoryResponse>(`/api/admin/expense-categories/${editing.id}`, {
          method: "PATCH",
          json: payload,
        })
      : await apiRequest<CategoryResponse>("/api/admin/expense-categories", {
          method: "POST",
          json: payload,
        });
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    const saved = result.data.category;
    if (editing) {
      setCategories((current) =>
        sortCategories(current.map((c) => (c.id === editing.id ? { ...c, ...saved } : c))),
      );
      toast.success("Kategori diperbarui.");
    } else {
      setCategories((current) =>
        sortCategories([
          ...current,
          { ...saved, createdAt: new Date().toISOString(), expenseCount: 0 },
        ]),
      );
      toast.success("Kategori ditambahkan.");
    }
    setModalOpen(false);
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-brand uppercase">
            <Tags className="size-3.5" />
            Data master
          </div>
          <h1 className="font-display text-[clamp(1.8rem,5vw,2.4rem)] font-extrabold tracking-[-0.03em] text-ink">
            Kategori pengeluaran
          </h1>
          <p className="mt-1.5 max-w-lg text-sm text-muted-foreground">
            Pilihan kategori saat staff mencatat pengeluaran. Kategori nonaktif
            tidak bisa dipilih lagi, tapi catatan lama tetap memakainya.
          </p>
        </div>
        <Button
          size="sm"
          onClick={openCreate}
          className="min-h-11 w-fit text-sm sm:min-h-9"
        >
          <CirclePlus className="size-4" />
          Tambah kategori
        </Button>
      </div>

      <section className="card overflow-hidden">
        {categories.length > 0 ? (
          <ul className="divide-y divide-line/70">
            {categories.map((category) => (
              <li
                key={category.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5"
              >
                <span
                  className={cn(
                    "grid size-9 shrink-0 place-items-center rounded-xl",
                    category.isActive
                      ? "bg-brand-soft text-brand-dark"
                      : "bg-[#f3ece4] text-[#a08c7b]",
                  )}
                >
                  <Tags className="size-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{category.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Urutan {category.sortOrder} · batas wajar{" "}
                    {formatRupiah(category.maxAmount ?? DEFAULT_EXPENSE_LIMIT)}
                    {category.maxAmount === null ? " (bawaan)" : ""} · dipakai{" "}
                    {category.expenseCount} kali
                  </p>
                </div>
                {category.requireReceiptPhoto ? (
                  <Badge tone="brand" className="shrink-0">
                    Wajib struk
                  </Badge>
                ) : null}
                <Badge tone={category.isActive ? "success" : "danger"} dot className="shrink-0">
                  {category.isActive ? "Aktif" : "Nonaktif"}
                </Badge>
                <button
                  type="button"
                  onClick={() => openEdit(category)}
                  className="inline-flex min-h-11 items-center gap-1 rounded-lg px-3 text-sm font-semibold text-muted-foreground transition hover:bg-[#f5ece2] hover:text-ink sm:min-h-9"
                >
                  <Pencil className="size-3" />
                  Edit
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="p-4 sm:p-5">
            <EmptyState
              icon={<Tags className="size-5" />}
              title="Belum ada kategori"
              description="Staff butuh minimal satu kategori aktif untuk mencatat pengeluaran."
              action={
                <Button
                  size="sm"
                  onClick={openCreate}
                  className="min-h-11 text-sm sm:min-h-9"
                >
                  <CirclePlus className="size-3.5" />
                  Tambah kategori
                </Button>
              }
            />
          </div>
        )}
      </section>

      <Modal
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editing ? "Edit kategori" : "Tambah kategori"}
        description="Urutan kecil tampil lebih dulu di pilihan staff."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button type="submit" form="category-form" className="flex-1" loading={saving}>
              {editing ? "Simpan" : "Tambah"}
            </Button>
          </div>
        }
      >
        <form id="category-form" onSubmit={submitForm} className="space-y-3.5">
          <Field label="Nama kategori" htmlFor="category-name" required error={fields.name}>
            <Input
              id="category-name"
              value={form.name}
              onChange={(event) => setForm((c) => ({ ...c, name: event.target.value }))}
              placeholder="mis. Bahan baku"
              autoFocus
              maxLength={40}
            />
          </Field>
          <Field
            label="Batas nominal wajar per pengeluaran"
            htmlFor="category-max"
            optional
            hint={`Isi Rp 0 untuk memakai batas bawaan (${formatRupiah(DEFAULT_EXPENSE_LIMIT)}). Pengeluaran di atas batas ini wajib disertai alasan tambahan.`}
            error={fields.maxAmount}
          >
            <MoneyInput
              id="category-max"
              value={form.maxAmount}
              onValueChange={(value) => setForm((c) => ({ ...c, maxAmount: value }))}
            />
          </Field>
          <Field label="Urutan" htmlFor="category-order" optional error={fields.sortOrder}>
            <Input
              id="category-order"
              type="number"
              inputMode="numeric"
              min={0}
              max={999}
              value={form.sortOrder}
              onChange={(event) => setForm((c) => ({ ...c, sortOrder: event.target.value }))}
              placeholder="0"
            />
          </Field>
          <label className="flex items-center justify-between gap-3 rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
            <span>
              <span className="block text-sm font-semibold text-ink">
                Wajib foto struk
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Staff harus mengunggah foto struk saat memakai kategori ini.
              </span>
            </span>
            <input
              type="checkbox"
              checked={form.requireReceiptPhoto}
              onChange={(event) =>
                setForm((c) => ({
                  ...c,
                  requireReceiptPhoto: event.target.checked,
                }))
              }
              className="size-4 shrink-0 accent-[var(--color-leaf,#3f8f5a)]"
            />
          </label>
          {editing ? (
            <label className="flex items-center justify-between rounded-xl border border-line bg-[#fffaf3] px-3.5 py-3">
              <span>
                <span className="block text-sm font-semibold text-ink">Kategori aktif</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  Nonaktifkan bila tidak boleh dipilih staff lagi.
                </span>
              </span>
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(event) => setForm((c) => ({ ...c, isActive: event.target.checked }))}
                className="size-4 accent-[var(--color-leaf,#3f8f5a)]"
              />
            </label>
          ) : null}
          {error ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-xs leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
