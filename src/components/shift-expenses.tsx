"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ExpenseCategoryOption, ShiftExpense } from "@/queries";

const STATUS_BADGE = {
  PENDING: { label: "Menunggu", tone: "warning" },
  APPROVED: { label: "Disetujui", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
} as const;

/** Total pengeluaran yang mengurangi kas di laci (tanpa yang ditolak). */
export function countedExpenseTotal(expenses: ShiftExpense[]) {
  return expenses
    .filter((expense) => expense.status !== "REJECTED")
    .reduce((sum, expense) => sum + expense.amount, 0);
}

export function ShiftExpenses({ expenses, shiftId, categories, onAdded }: {
  expenses: ShiftExpense[];
  shiftId?: string;
  /** Kategori aktif; wajib diisi bersama `shiftId` agar form tampil. */
  categories?: ExpenseCategoryOption[];
  onAdded?: (expense: ShiftExpense) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const total = countedExpenseTotal(expenses);
  const pending = expenses.filter((expense) => expense.status === "PENDING").length;
  const canAdd = Boolean(shiftId && onAdded && categories);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shiftId || !onAdded || submitting.current) return;
    if (!categoryId) {
      setError("Pilih kategori pengeluaran.");
      return;
    }
    if (!description.trim() || amount <= 0 || amount > 500_000_000) {
      setError("Isi keterangan dan nominal antara Rp 1 sampai Rp 500.000.000.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError(null);
    const result = await apiRequest<{ expense: ShiftExpense }>(`/api/shifts/${shiftId}/expenses`, {
      method: "POST", json: { categoryId, description, amount },
    });
    submitting.current = false;
    setSaving(false);
    if (!result.ok) {
      setError(result.fields?.categoryId ?? result.error);
      return;
    }
    onAdded(result.data.expense);
    setDescription("");
    setAmount(0);
    toast.success("Pengeluaran tersimpan dan menunggu persetujuan admin.");
  }

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-ink">Pengeluaran shift</h2>
        <span className="text-sm font-bold text-berry">{formatRupiah(total)}</span>
      </div>
      {canAdd ? (
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Catat uang keluar dari kas, misalnya untuk beli es atau plastik.
            Pengeluaran mengurangi kas di laci, lalu diperiksa admin. Kalau
            ditolak, nominalnya harus tetap disetor.
          </p>
          <Field label="Kategori" htmlFor="expense-category" required>
            <select
              id="expense-category"
              value={categoryId}
              onChange={(event) => setCategoryId(event.target.value)}
              required
              disabled={saving || categories!.length === 0}
              className="input-base h-11 rounded-xl pr-8 text-sm"
            >
              <option value="" disabled>
                {categories!.length === 0 ? "Belum ada kategori. Hubungi admin." : "Pilih kategori"}
              </option>
              {categories!.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Keterangan pengeluaran" htmlFor="expense-description" required>
            <Input id="expense-description" value={description} onChange={(event) => setDescription(event.target.value)} maxLength={200} required disabled={saving} placeholder="Contoh: Beli es batu" />
          </Field>
          <Field label="Nominal pengeluaran" htmlFor="expense-amount" required>
            <MoneyInput id="expense-amount" value={amount} onValueChange={setAmount} required disabled={saving} />
          </Field>
          {error ? <p role="alert" className="field-error">{error}</p> : null}
          <Button type="submit" loading={saving} className="w-full">Simpan pengeluaran</Button>
        </form>
      ) : null}
      {pending > 0 ? (
        <p className="rounded-xl bg-sun-soft px-3 py-2 text-[11px] text-[#8a6107]">
          {pending} pengeluaran menunggu persetujuan admin.
        </p>
      ) : null}
      {expenses.length > 0 ? (
        <ul className="divide-y divide-line">
          {expenses.map((expense) => {
            const badge = STATUS_BADGE[expense.status];
            return (
              <li key={expense.id} className="flex items-start justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <p className="break-words font-semibold text-ink">{expense.description}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {formatTime(expense.createdAt)}
                    {expense.categoryName ? <span>· {expense.categoryName}</span> : null}
                    <Badge tone={badge.tone} className="px-1.5 py-0.5 text-[9px]">
                      {badge.label}
                    </Badge>
                  </p>
                  {expense.status === "REJECTED" && expense.reviewNote ? (
                    <p className="mt-1 text-[11px] text-berry">Alasan: {expense.reviewNote}</p>
                  ) : null}
                </div>
                <span
                  className={cn(
                    "shrink-0 font-semibold",
                    expense.status === "REJECTED" ? "text-muted-foreground line-through" : "text-berry",
                  )}
                >
                  − {formatRupiah(expense.amount)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : <p className="text-xs text-muted-foreground">Belum ada pengeluaran tercatat.</p>}
    </section>
  );
}
