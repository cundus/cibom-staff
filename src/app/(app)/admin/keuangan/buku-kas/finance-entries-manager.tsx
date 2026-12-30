"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, CirclePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import {
  FINANCE_CATEGORIES,
  recordedElsewhere,
} from "@/lib/finance-categories";
import { cn } from "@/lib/format";

type BranchOption = { id: string; name: string; businessUnitId: string };
type BusinessUnitOption = { id: string; name: string };

type EntryForm = {
  entryDate: string;
  type: "INCOME" | "EXPENSE";
  category: string;
  branchId: string;
  businessUnitId: string;
  paymentMethod: "CASH" | "TRANSFER" | "QRIS";
  amount: number;
  description: string;
  note: string;
};

const PAYMENT_LABELS = {
  CASH: "Tunai",
  TRANSFER: "Transfer",
  QRIS: "QRIS",
} as const;

/**
 * Tombol "Catat transaksi" + modal pemasukan/pengeluaran umum. Daftar transaksi
 * tetap dirender di server; setelah simpan, halaman di-refresh.
 */
export function FinanceEntriesManager({
  today,
  branchOptions,
  businessUnitOptions,
  canManage = false,
}: {
  today: string;
  branchOptions: BranchOption[];
  businessUnitOptions: BusinessUnitOption[];
  /** Hanya pemegang `finance:manage` yang boleh mencatat transaksi. */
  canManage?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const emptyForm: EntryForm = {
    entryDate: today,
    type: "EXPENSE",
    category: "",
    branchId: "",
    businessUnitId: "",
    paymentMethod: "CASH",
    amount: 0,
    description: "",
    note: "",
  };
  const [form, setForm] = useState<EntryForm>(emptyForm);

  const visibleBranchOptions = form.businessUnitId
    ? branchOptions.filter(
        (branch) => branch.businessUnitId === form.businessUnitId,
      )
    : branchOptions;

  function openModal() {
    setForm(emptyForm);
    setFields({});
    setError(null);
    setOpen(true);
  }

  function patch(next: Partial<EntryForm>) {
    setForm((current) => ({ ...current, ...next }));
  }

  /** Cabang tertentu selalu menentukan unit usahanya. */
  function changeBranch(branchId: string) {
    const branch = branchOptions.find((option) => option.id === branchId);
    setForm((current) => ({
      ...current,
      branchId,
      businessUnitId: branch?.businessUnitId ?? current.businessUnitId,
    }));
  }

  /** Ganti unit usaha: cabang yang bukan milik unit baru otomatis direset. */
  function changeBusinessUnit(businessUnitId: string) {
    setForm((current) => {
      const branch = branchOptions.find(
        (option) => option.id === current.branchId,
      );
      const keepBranch =
        Boolean(branch) &&
        Boolean(businessUnitId) &&
        branch?.businessUnitId === businessUnitId;
      return {
        ...current,
        businessUnitId,
        branchId: keepBranch ? current.branchId : "",
      };
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setFields({});

    const result = await apiRequest("/api/admin/finance/entries", {
      method: "POST",
      json: {
        entryDate: form.entryDate,
        type: form.type,
        category: form.category,
        branchId: form.branchId || null,
        businessUnitId: form.branchId ? null : form.businessUnitId || null,
        paymentMethod: form.paymentMethod,
        amount: form.amount,
        description: form.description,
        note: form.note.trim() || null,
      },
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.error);
      setFields(result.fields ?? {});
      return;
    }

    toast.success(
      form.type === "INCOME"
        ? "Pemasukan berhasil dicatat."
        : "Pengeluaran berhasil dicatat.",
    );
    setOpen(false);
    router.refresh();
  }

  if (!canManage) return null;

  return (
    <>
      <Button size="sm" onClick={openModal}>
        <CirclePlus className="size-4" />
        Catat transaksi
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Catat transaksi keuangan"
        description="Pemasukan atau pengeluaran umum di luar shift. Pilih unit usaha untuk biaya khusus unit, atau Pusat / Umum bila tidak terikat cabang."
        size="lg"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Batal
            </Button>
            <Button type="submit" form="finance-entry-form" className="flex-1" loading={saving}>
              Simpan
            </Button>
          </div>
        }
      >
        <form id="finance-entry-form" onSubmit={submit} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: "EXPENSE", label: "Pengeluaran" },
                { value: "INCOME", label: "Pemasukan" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() =>
                  patch({
                    type: option.value,
                    category:
                      option.value === "INCOME"
                        ? FINANCE_CATEGORIES.INCOME[0]
                        : "",
                  })
                }
                className={cn(
                  "rounded-xl border px-3 py-2.5 text-sm font-semibold transition",
                  form.type === option.value
                    ? option.value === "INCOME"
                      ? "border-leaf bg-leaf-soft text-leaf"
                      : "border-berry bg-berry-soft text-berry"
                    : "border-line bg-white text-muted-foreground hover:text-ink",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Tanggal" htmlFor="finance-date" required error={fields.entryDate}>
              <Input
                id="finance-date"
                type="date"
                value={form.entryDate}
                onChange={(event) => patch({ entryDate: event.target.value })}
              />
            </Field>
            <Field
              label="Metode bayar"
              htmlFor="finance-method"
              required
              error={fields.paymentMethod}
            >
              <Select
                id="finance-method"
                value={form.paymentMethod}
                onChange={(event) =>
                  patch({
                    paymentMethod: event.target.value as EntryForm["paymentMethod"],
                  })
                }
              >
                {Object.entries(PAYMENT_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Kategori" htmlFor="finance-category" required error={fields.category}>
            <Select
              id="finance-category"
              value={form.category}
              onChange={(event) => patch({ category: event.target.value })}
            >
              <option value="" disabled>
                Pilih kategori
              </option>
              {FINANCE_CATEGORIES[form.type].map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </Select>
            {form.type === "EXPENSE" ? (
              <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                Uang harian sudah tercatat di shift. Belanja bahan dicatat di{" "}
                <Link
                  href="/admin/produksi/pembelian"
                  className="font-semibold underline underline-offset-2 hover:text-ink"
                >
                  Belanja barang
                </Link>
                .
              </p>
            ) : null}
          </Field>

          <div className="grid gap-3 sm:grid-cols-3">
            <Field
              label="Unit usaha"
              htmlFor="finance-business-unit"
              optional
              error={fields.businessUnitId}
            >
              <Select
                id="finance-business-unit"
                value={form.businessUnitId}
                onChange={(event) => changeBusinessUnit(event.target.value)}
              >
                <option value="">Umum / Semua usaha</option>
                {businessUnitOptions.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Cabang" htmlFor="finance-branch" optional error={fields.branchId}>
              <Select
                id="finance-branch"
                value={form.branchId}
                onChange={(event) => changeBranch(event.target.value)}
              >
                <option value="">Pusat / Umum</option>
                {visibleBranchOptions.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Nominal" htmlFor="finance-amount" required error={fields.amount}>
              <MoneyInput
                id="finance-amount"
                value={form.amount}
                onValueChange={(value) => patch({ amount: value })}
              />
            </Field>
          </div>

          <Field
            label="Keterangan"
            htmlFor="finance-description"
            required
            error={fields.description}
          >
            <Input
              id="finance-description"
              value={form.description}
              onChange={(event) => patch({ description: event.target.value })}
              placeholder="mis. Gaji Desember"
              maxLength={200}
            />
            {form.type === "EXPENSE" && recordedElsewhere(form.description) ? (
              <p role="alert" className="mt-1.5 rounded-xl bg-sun-soft px-3 py-2 text-sm text-[#8a6107]">
                {recordedElsewhere(form.description)}
              </p>
            ) : null}
          </Field>

          <Field label="Catatan" htmlFor="finance-note" optional error={fields.note}>
            <Textarea
              id="finance-note"
              value={form.note}
              onChange={(event) => patch({ note: event.target.value })}
              maxLength={500}
              placeholder="Detail tambahan, nomor nota, atau nama vendor"
              className="min-h-[68px]"
            />
          </Field>

          {error ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
        </form>
      </Modal>
    </>
  );
}
