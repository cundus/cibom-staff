"use client";

import { useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import {
  effectiveExpenseLimit,
  REPEAT_EXPENSE_SHIFT_THRESHOLD,
} from "@/lib/expense-rules";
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

export function ShiftExpenses({
  expenses,
  shiftId,
  categories,
  onAdded,
}: {
  expenses: ShiftExpense[];
  shiftId?: string;
  /** Kategori aktif; wajib diisi bersama `shiftId` agar form tampil. */
  categories?: ExpenseCategoryOption[];
  onAdded?: (expense: ShiftExpense) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(0);
  const [limitReason, setLimitReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitting = useRef(false);

  const countedExpenses = expenses.filter((expense) => expense.status !== "REJECTED");
  const total = countedExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const pending = expenses.filter((expense) => expense.status === "PENDING").length;
  const canAdd = Boolean(shiftId && onAdded && categories);

  const selectedCategory = categories?.find((c) => c.id === categoryId);
  const limit = effectiveExpenseLimit(selectedCategory?.maxAmount);
  const aboveLimit = Boolean(categoryId && amount > limit);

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
    if (aboveLimit && limitReason.trim().length < 5) {
      setError(
        `Pengeluaran di atas batas wajar (${formatRupiah(limit)}) wajib disertai alasan tambahan minimal 5 karakter.`,
      );
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError(null);
    const result = await apiRequest<{ expense: ShiftExpense }>(
      `/api/shifts/${shiftId}/expenses`,
      {
        method: "POST",
        json: {
          categoryId,
          description,
          amount,
          limitReason: aboveLimit ? limitReason.trim() : undefined,
        },
      },
    );
    submitting.current = false;
    setSaving(false);
    if (!result.ok) {
      setError(
        result.fields?.limitReason ??
          result.fields?.categoryId ??
          result.error,
      );
      return;
    }
    onAdded(result.data.expense);
    setDescription("");
    setAmount(0);
    setLimitReason("");
    toast.success("Pengeluaran tersimpan dan menunggu persetujuan admin.");
  }

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-ink">
          Pengeluaran shift
        </h2>
        <span className="text-sm font-bold text-berry">{formatRupiah(total)}</span>
      </div>
      {canAdd ? (
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Catat uang keluar dari kas, misalnya untuk beli es atau plastik.
            Pengeluaran mengurangi kas di laci, lalu diperiksa admin. Kalau
            ditolak, nominalnya harus tetap disetor.
          </p>
          {countedExpenses.length >= REPEAT_EXPENSE_SHIFT_THRESHOLD - 1 ? (
            <p className="flex items-start gap-2 rounded-xl bg-sun-soft px-3 py-2 text-[11px] text-[#8a6107]">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Sudah ada {countedExpenses.length} pengeluaran di shift ini.
                Pengeluaran berulang akan ditandai khusus di laporan admin.
              </span>
            </p>
          ) : null}
          <Field label="Kategori" htmlFor="expense-category" required>
            <select
              id="expense-category"
              value={categoryId}
              onChange={(event) => {
                setCategoryId(event.target.value);
                setError(null);
              }}
              required
              disabled={saving || categories!.length === 0}
              className="input-base h-11 rounded-xl pr-8 text-sm"
            >
              <option value="" disabled>
                {categories!.length === 0
                  ? "Belum ada kategori. Hubungi admin."
                  : "Pilih kategori"}
              </option>
              {categories!.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name} (batas {formatRupiah(effectiveExpenseLimit(category.maxAmount))})
                </option>
              ))}
            </select>
          </Field>
          <Field
            label="Keterangan pengeluaran"
            htmlFor="expense-description"
            required
          >
            <Input
              id="expense-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={200}
              required
              disabled={saving}
              placeholder="Contoh: Beli es batu"
            />
          </Field>
          <Field
            label="Nominal pengeluaran"
            htmlFor="expense-amount"
            required
            hint={
              selectedCategory
                ? `Batas wajar ${selectedCategory.name}: ${formatRupiah(limit)}`
                : undefined
            }
          >
            <MoneyInput
              id="expense-amount"
              value={amount}
              onValueChange={(value) => {
                setAmount(value);
                setError(null);
              }}
              required
              disabled={saving}
            />
          </Field>
          {aboveLimit ? (
            <div className="rounded-xl border border-sun/40 bg-sun-soft p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8a6107]">
                <TriangleAlert className="size-3.5 shrink-0" />
                Melebihi batas wajar {formatRupiah(limit)}
              </p>
              <Field
                label="Alasan nominal besar"
                htmlFor="expense-limit-reason"
                required
              >
                <Textarea
                  id="expense-limit-reason"
                  value={limitReason}
                  onChange={(event) => setLimitReason(event.target.value)}
                  maxLength={200}
                  disabled={saving}
                  placeholder="mis. Stok minyak habis total karena ramai akhir pekan"
                  className="min-h-[64px] bg-white"
                />
              </Field>
            </div>
          ) : null}
          {error ? (
            <p role="alert" className="field-error">
              {error}
            </p>
          ) : null}
          <Button type="submit" loading={saving} className="w-full">
            Simpan pengeluaran
          </Button>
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
              <li
                key={expense.id}
                className="flex items-start justify-between gap-3 py-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 break-words font-semibold text-ink">
                    <span>{expense.description}</span>
                    {expense.isAboveLimit ? (
                      <Badge tone="warning" className="px-1.5 py-0.5 text-[8px]">
                        Di atas batas
                      </Badge>
                    ) : null}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-muted-foreground">
                    {formatTime(expense.createdAt)}
                    {expense.categoryName ? (
                      <span>· {expense.categoryName}</span>
                    ) : null}
                    <Badge
                      tone={badge.tone}
                      className="px-1.5 py-0.5 text-[9px]"
                    >
                      {badge.label}
                    </Badge>
                  </p>
                  {expense.limitReason ? (
                    <p className="mt-1 text-[11px] text-[#8a6107]">
                      Alasan nominal besar: {expense.limitReason}
                    </p>
                  ) : null}
                  {expense.status === "REJECTED" && expense.reviewNote ? (
                    <p className="mt-1 text-[11px] text-berry">
                      Alasan tolak: {expense.reviewNote}
                    </p>
                  ) : null}
                </div>
                <span
                  className={cn(
                    "shrink-0 font-semibold",
                    expense.status === "REJECTED"
                      ? "text-muted-foreground line-through"
                      : "text-berry",
                  )}
                >
                  − {formatRupiah(expense.amount)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          Belum ada pengeluaran tercatat.
        </p>
      )}
    </section>
  );
}
