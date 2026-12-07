"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  CircleAlert,
  CirclePlus,
  Cookie,
  Pencil,
  Store,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { PageHeader } from "@/components/ui/page-header";
import { StatCard } from "@/components/ui/stat-card";
import { apiRequest } from "@/lib/client-api";
import { cn, formatDate } from "@/lib/format";
import type { BusinessUnitListItem } from "@/queries/business-units";

type FormState = {
  code: string;
  name: string;
  sortOrder: string;
  isActive: boolean;
};

const EMPTY_FORM: FormState = {
  code: "",
  name: "",
  sortOrder: "",
  isActive: true,
};

function sortUnits(rows: BusinessUnitListItem[]) {
  return [...rows].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "id"),
  );
}

function payloadFor(form: FormState) {
  const sortOrder =
    form.sortOrder.trim() === "" ? 0 : Number(form.sortOrder);
  return {
    code: form.code.trim(),
    name: form.name.trim(),
    sortOrder: Number.isInteger(sortOrder) && sortOrder >= 0 ? sortOrder : 0,
  };
}

export function BusinessUnitManager({
  initialBusinessUnits,
}: {
  initialBusinessUnits: BusinessUnitListItem[];
}) {
  const router = useRouter();
  const [units, setUnits] = useState(initialBusinessUnits);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BusinessUnitListItem | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const activeCount = units.filter((unit) => unit.isActive).length;
  const totalBranches = units.reduce((sum, unit) => sum + unit.branchCount, 0);
  const totalProducts = units.reduce(
    (sum, unit) => sum + unit.activeProductCount,
    0,
  );

  function openCreate() {
    setEditing(null);
    setForm({
      ...EMPTY_FORM,
      sortOrder: String(units.length),
    });
    setError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  function openEdit(unit: BusinessUnitListItem) {
    setEditing(unit);
    setForm({
      code: unit.code,
      name: unit.name,
      sortOrder: String(unit.sortOrder),
      isActive: unit.isActive,
    });
    setError(null);
    setFieldErrors({});
    setModalOpen(true);
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});
    setSaving(true);

    const result = await apiRequest<{ businessUnit: BusinessUnitListItem }>(
      editing
        ? `/api/admin/business-units/${editing.id}`
        : "/api/admin/business-units",
      {
        method: editing ? "PATCH" : "POST",
        json: editing
          ? { ...payloadFor(form), isActive: form.isActive }
          : payloadFor(form),
      },
    );
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      if (result.fields) setFieldErrors(result.fields);
      return;
    }

    const saved = result.data.businessUnit;
    if (editing) {
      setUnits((current) =>
        sortUnits(
          current.map((unit) =>
            unit.id === editing.id ? { ...unit, ...saved } : unit,
          ),
        ),
      );
      toast.success(`Unit usaha "${saved.name}" diperbarui.`);
    } else {
      setUnits((current) =>
        sortUnits([
          ...current,
          {
            ...saved,
            branchCount: 0,
            activeBranchCount: 0,
            activeProductCount: 0,
          },
        ]),
      );
      toast.success(`Unit usaha "${saved.name}" ditambahkan.`);
    }
    setModalOpen(false);
    router.refresh();
  }

  async function toggleActive(unit: BusinessUnitListItem) {
    const result = await apiRequest<{ businessUnit: BusinessUnitListItem }>(
      `/api/admin/business-units/${unit.id}`,
      {
        method: "PATCH",
        json: {
          code: unit.code,
          name: unit.name,
          sortOrder: unit.sortOrder,
          isActive: !unit.isActive,
        },
      },
    );
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    setUnits((current) =>
      current.map((row) =>
        row.id === unit.id ? { ...row, isActive: !unit.isActive } : row,
      ),
    );
    toast.success(
      !unit.isActive
        ? `Unit usaha "${unit.name}" diaktifkan.`
        : `Unit usaha "${unit.name}" dinonaktifkan.`,
    );
    router.refresh();
  }

  return (
    <div className="space-y-5 animate-fade-up sm:space-y-6">
      <PageHeader
        eyebrow="Data master"
        title="Unit usaha"
        description="Kelola lini usaha (Cimol, Jasuke, dst.). Setiap cabang terikat ke satu unit usaha, sedangkan produk bisa khusus satu unit atau bersama lintas usaha."
        actions={
          <Button onClick={openCreate}>
            <CirclePlus className="size-4" />
            Tambah unit usaha
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Total unit"
          value={String(units.length)}
          hint="Terdaftar di master"
          icon={<Building2 className="size-4" />}
        />
        <StatCard
          label="Unit aktif"
          value={String(activeCount)}
          hint="Tampil di form cabang/produk"
          icon={<Building2 className="size-4" />}
        />
        <StatCard
          label="Total cabang"
          value={String(totalBranches)}
          hint="Terikat ke unit usaha"
          icon={<Store className="size-4" />}
        />
        <StatCard
          label="Produk aktif"
          value={String(totalProducts)}
          hint="Khusus unit usaha"
          icon={<Cookie className="size-4" />}
        />
      </div>

      <section className="card overflow-hidden">
        <div className="border-b border-line/80 px-4 py-3.5 sm:px-5">
          <h2 className="font-display text-base font-bold text-ink">
            Daftar unit usaha
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Urutan menentukan posisi unit pada dropdown cabang dan produk.
            Produk bersama (tanpa unit) tidak dihitung di sini.
          </p>
        </div>

        {units.length > 0 ? (
          <div className="divide-y divide-line/70">
            {units.map((unit) => (
              <div
                key={unit.id}
                className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex size-7 items-center justify-center rounded-lg bg-[#f6efe6] text-xs font-bold text-ink">
                      #{unit.sortOrder}
                    </span>
                    <p className="font-display text-base font-bold text-ink">
                      {unit.name}
                    </p>
                    <Badge tone="outline" className="font-mono text-xs">
                      {unit.code}
                    </Badge>
                    <Badge tone={unit.isActive ? "success" : "danger"} dot>
                      {unit.isActive ? "Aktif" : "Nonaktif"}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-[#fffaf3] px-2 py-0.5">
                      <Store className="size-3 text-brand" />
                      {unit.branchCount} cabang ({unit.activeBranchCount} aktif)
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-[#fffaf3] px-2 py-0.5">
                      <Cookie className="size-3 text-brand" />
                      {unit.activeProductCount} produk aktif
                    </span>
                    <span>· dibuat {formatDate(unit.createdAt)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openEdit(unit)}
                  >
                    <Pencil className="size-3.5" />
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void toggleActive(unit)}
                    className={cn(
                      unit.isActive
                        ? "text-muted-foreground hover:bg-berry-soft hover:text-berry"
                        : "text-leaf hover:bg-leaf-soft",
                    )}
                  >
                    {unit.isActive ? "Nonaktifkan" : "Aktifkan"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-6">
            <EmptyState
              icon={<Building2 className="size-5" />}
              title="Belum ada unit usaha"
              description="Tambahkan unit usaha pertama agar cabang dan produk bisa dipisahkan per lini usaha."
              action={
                <Button onClick={openCreate}>
                  <CirclePlus className="size-4" />
                  Tambah unit usaha
                </Button>
              }
            />
          </div>
        )}
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-line bg-white px-4 py-3">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-[#a98f79]" />
        <p className="text-xs leading-relaxed text-muted-foreground">
          Unit usaha tidak bisa dinonaktifkan selama masih memiliki cabang aktif
          atau shift berjalan. Nonaktifkan cabangnya terlebih dahulu agar
          operasional tidak terputus.
        </p>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editing ? "Edit unit usaha" : "Tambah unit usaha"}
        description={
          editing
            ? `Perbarui kode, nama, urutan, atau status ${editing.name}.`
            : "Unit usaha aktif langsung tersedia di form cabang dan produk."
        }
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              onClick={() => setModalOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              type="submit"
              form="business-unit-form"
              className="flex-1"
              loading={saving}
            >
              {editing ? "Simpan perubahan" : "Tambah unit"}
            </Button>
          </div>
        }
      >
        <form
          id="business-unit-form"
          onSubmit={submitForm}
          className="space-y-4"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field
              label="Nama unit usaha"
              htmlFor="bu-name"
              required
              error={fieldErrors.name}
            >
              <Input
                id="bu-name"
                value={form.name}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    name: event.target.value,
                  }))
                }
                placeholder="mis. Cimol"
                maxLength={80}
                autoFocus
                required
              />
            </Field>
            <Field
              label="Kode unik"
              htmlFor="bu-code"
              required
              hint="Huruf kapital, angka, _ atau -."
              error={fieldErrors.code}
            >
              <Input
                id="bu-code"
                value={form.code}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    code: event.target.value.toUpperCase(),
                  }))
                }
                placeholder="mis. CIMOL"
                maxLength={32}
                required
              />
            </Field>
          </div>

          <Field
            label="Urutan tampil"
            htmlFor="bu-sort"
            hint="Angka kecil tampil lebih dulu."
            error={fieldErrors.sortOrder}
          >
            <Input
              id="bu-sort"
              type="number"
              min="0"
              max="9999"
              value={form.sortOrder}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  sortOrder: event.target.value,
                }))
              }
            />
          </Field>

          {editing ? (
            <label className="flex cursor-pointer items-center gap-2.5 text-sm">
              <input
                type="checkbox"
                checked={form.isActive}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    isActive: event.target.checked,
                  }))
                }
                className="size-4 accent-brand"
              />
              <span className="font-semibold text-ink">
                Aktif dan tampil di form cabang/produk
              </span>
            </label>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="flex items-start gap-1.5 rounded-xl bg-berry-soft px-3 py-2 text-sm text-berry"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}
        </form>
      </Modal>
    </div>
  );
}
