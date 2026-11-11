"use client";

import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah, formatTime } from "@/lib/format";
import type { ShiftExpense } from "@/lib/queries";

export function ShiftExpenses({ expenses, shiftId, onAdded }: {
  expenses: ShiftExpense[];
  shiftId?: string;
  onAdded?: (expense: ShiftExpense) => void;
}) {
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);
  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!shiftId || !onAdded || submitting.current) return;
    if (!description.trim() || amount <= 0 || amount > 500_000_000) {
      setError("Isi keterangan dan nominal antara Rp 1 sampai Rp 500.000.000.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError(null);
    const result = await apiRequest<{ expense: ShiftExpense }>(`/api/shifts/${shiftId}/expenses`, {
      method: "POST", json: { description, amount },
    });
    submitting.current = false;
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onAdded(result.data.expense);
    setDescription("");
    setAmount(0);
    toast.success("Pengeluaran tersimpan. Kas shift sudah dikurangi.");
  }

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-ink">Pengeluaran shift</h2>
        <span className="text-sm font-bold text-berry">{formatRupiah(total)}</span>
      </div>
      {shiftId && onAdded ? (
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-muted-foreground">Catat uang keluar dari kas, misalnya untuk beli es atau plastik. Pengeluaran mengurangi kas akhir shift.</p>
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
      {expenses.length > 0 ? (
        <ul className="divide-y divide-line">
          {expenses.map((expense) => (
            <li key={expense.id} className="flex items-start justify-between gap-3 py-3 text-xs">
              <div className="min-w-0">
                <p className="break-words font-semibold text-ink">{expense.description}</p>
                <p className="mt-1 text-muted-foreground">{formatTime(expense.createdAt)}</p>
              </div>
              <span className="shrink-0 font-semibold text-berry">− {formatRupiah(expense.amount)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-muted-foreground">Belum ada pengeluaran tercatat.</p>}
    </section>
  );
}
