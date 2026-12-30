"use client";

import { useEffect, useRef, useState } from "react";
import { Ban, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { ProofThumbnail } from "@/components/proof-thumbnail";
import { ProofUploadInput } from "@/components/proof-upload-input";
import { ReversalDialog } from "@/components/reversal-dialog";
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
import { isConsumableExpenseCategoryName } from "@/lib/inventory";
import { isWageCategoryName } from "@/lib/wages";
import { cn } from "@/lib/utils";
import type { ExpenseCategoryOption, ShiftExpense } from "@/queries";

const STATUS_BADGE = {
  PENDING: { label: "Menunggu", tone: "warning" },
  APPROVED: { label: "Disetujui", tone: "success" },
  REJECTED: { label: "Ditolak", tone: "danger" },
  CANCELLED: { label: "Dibatalkan", tone: "danger" },
} as const;

export function ShiftExpenses({
  expenses,
  shiftId,
  categories: allCategories,
  onAdded,
  onCancelled,
  showCreator = false,
  listFirst = false,
  onDraftChange,
}: {
  expenses: ShiftExpense[];
  shiftId?: string;
  /** Kategori aktif; wajib diisi bersama `shiftId` agar form tampil. */
  categories?: ExpenseCategoryOption[];
  onAdded?: (expense: ShiftExpense) => void;
  onCancelled?: (expenseId: string) => void;
  /** Tampilkan penginput; berguna bila shift dijaga lebih dari satu orang. */
  showCreator?: boolean;
  /** Tampilkan daftar di atas isian, dipakai di langkah pertama tutup shift. */
  listFirst?: boolean;
  /** `true` selama ada isian yang belum ditekan Tambah. */
  onDraftChange?: (hasDraft: boolean) => void;
}) {
  const [categoryId, setCategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState(0);
  const [limitReason, setLimitReason] = useState("");
  const [confirmedTwin, setConfirmedTwin] = useState(false);
  /** Server menemukan nominal melebihi uang laci dan meminta kepastian. */
  const [overCash, setOverCash] = useState(false);
  const [confirmedOverCash, setConfirmedOverCash] = useState(false);
  const [receiptPhotoKey, setReceiptPhotoKey] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ShiftExpense | null>(null);
  const submitting = useRef(false);
  /**
   * Kunci idempotensi per percobaan simpan. Dipakai ulang saat retry setelah
   * error jaringan/server, lalu dibuang setelah sukses atau saat isian berubah.
   */
  const idempotencyKeyRef = useRef<string | null>(null);

  function resetIdempotencyKey() {
    idempotencyKeyRef.current = null;
  }

  const countedExpenses = expenses.filter(
    (expense) =>
      expense.status !== "REJECTED" && expense.status !== "CANCELLED",
  );
  const total = countedExpenses.reduce((sum, expense) => sum + expense.amount, 0);
  const pending = expenses.filter((expense) => expense.status === "PENDING").length;
  // Uang harian hanya lewat daftar nama di layar Tutup shift.
  const categories = allCategories?.filter(
    (category) => !isWageCategoryName(category.name),
  );
  const canAdd = Boolean(shiftId && onAdded && categories);

  const selectedCategory = categories?.find((c) => c.id === categoryId);
  const limit = effectiveExpenseLimit(selectedCategory?.maxAmount);
  const aboveLimit = Boolean(categoryId && amount > limit);
  const receiptRequired = Boolean(selectedCategory?.requireReceiptPhoto);

  /** Kategori dan nominal yang sama sudah ada: bisa jadi tercatat dua kali. */
  const twin = amount > 0
    ? countedExpenses.find(
        (expense) =>
          expense.categoryId === categoryId && expense.amount === amount,
      )
    : undefined;

  const hasDraft = description.trim() !== "" || amount > 0;
  useEffect(() => {
    onDraftChange?.(hasDraft);
  }, [hasDraft, onDraftChange]);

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
    if (twin && !confirmedTwin) {
      setError(
        "Pengeluaran yang sama sudah ada. Centang dulu bila ini memang pengeluaran lain.",
      );
      return;
    }
    if (overCash && !confirmedOverCash) {
      setError("Cek lagi nominalnya. Centang dulu bila memang benar.");
      return;
    }
    if (receiptRequired && !receiptPhotoKey) {
      setError("Kategori ini mewajibkan foto struk.");
      return;
    }
    submitting.current = true;
    setSaving(true);
    setError(null);
    const idempotencyKey =
      idempotencyKeyRef.current ?? crypto.randomUUID();
    idempotencyKeyRef.current = idempotencyKey;
    const result = await apiRequest<{ expense: ShiftExpense }>(
      `/api/shifts/${shiftId}/expenses`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        json: {
          categoryId,
          description,
          amount,
          limitReason: aboveLimit ? limitReason.trim() : undefined,
          receiptPhotoKey: receiptPhotoKey ?? undefined,
          confirmOverCash: confirmedOverCash || undefined,
        },
      },
    );
    submitting.current = false;
    setSaving(false);
    if (!result.ok) {
      // Pertahankan kunci untuk retry setelah error jaringan/server; error
      // validasi/konflik memaksa isian berubah sehingga kunci lama dibuang.
      if (result.status !== 0 && result.status < 500) {
        resetIdempotencyKey();
      }
      if (result.fields?.confirmOverCash) setOverCash(true);
      setError(
        result.fields?.limitReason ??
          result.fields?.categoryId ??
          result.error,
      );
      return;
    }
    resetIdempotencyKey();
    onAdded(result.data.expense);
    setCategoryId("");
    setDescription("");
    setAmount(0);
    setLimitReason("");
    setConfirmedTwin(false);
    setOverCash(false);
    setConfirmedOverCash(false);
    setReceiptPhotoKey(null);
    toast.success("Pengeluaran tersimpan dan menunggu persetujuan admin.");
  }

  const list = (
    <>
      {expenses.length > 0 ? (
        <ul className="divide-y divide-line">
          {expenses.map((expense) => {
            const badge = STATUS_BADGE[expense.status];
            return (
              <li
                key={expense.id}
                className="flex items-start justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 break-words font-semibold text-ink">
                    <span>{expense.description}</span>
                    {expense.isAboveLimit ? (
                      <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
                        Di atas batas
                      </Badge>
                    ) : null}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                    {formatTime(expense.createdAt)}
                    {expense.categoryName ? (
                      <span>· {expense.categoryName}</span>
                    ) : null}
                    {showCreator && expense.createdByName ? (
                      <span>· {expense.createdByName}</span>
                    ) : null}
                    <Badge
                      tone={badge.tone}
                      className="px-1.5 py-0.5 text-xs"
                    >
                      {badge.label}
                    </Badge>
                  </p>
                  {expense.receiptPhotoKey ? (
                    <ProofThumbnail
                      photoKey={expense.receiptPhotoKey}
                      label="Foto struk pengeluaran"
                      className="mt-1.5"
                    />
                  ) : null}
                  {expense.limitReason ? (
                    <p className="mt-1 text-xs text-[#8a6107]">
                      Alasan nominal: {expense.limitReason}
                    </p>
                  ) : null}
                  {expense.status === "REJECTED" && expense.reviewNote ? (
                    <p className="mt-1 text-xs text-berry">
                      Alasan tolak: {expense.reviewNote}
                    </p>
                  ) : null}
                  {expense.status === "CANCELLED" && expense.cancelReason ? (
                    <p className="mt-1 text-xs text-berry">
                      Dibatalkan: {expense.cancelReason}
                    </p>
                  ) : null}
                </div>
                <div className="shrink-0 space-y-1 text-right">
                  <span
                    className={cn(
                      "block font-semibold",
                      expense.status === "REJECTED" ||
                        expense.status === "CANCELLED"
                        ? "text-muted-foreground line-through"
                        : "text-berry",
                    )}
                  >
                    − {formatRupiah(expense.amount)}
                  </span>
                  {shiftId && expense.status === "PENDING" ? (
                    <button
                      type="button"
                      onClick={() => setCancelTarget(expense)}
                      className="inline-flex min-h-9 items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-berry"
                    >
                      <Ban className="size-3" />
                      Batalkan
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-xs text-muted-foreground">
          Belum ada pengeluaran tercatat.
        </p>
      )}
    </>
  );

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-base font-bold text-ink">
          Pengeluaran shift
        </h2>
        <span className="text-sm font-bold text-berry">{formatRupiah(total)}</span>
      </div>
      {listFirst ? list : null}
      {canAdd ? (
        <form onSubmit={save} className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Catat uang keluar dari kas, misalnya untuk beli es atau plastik.
            Pengeluaran mengurangi kas di laci, lalu diperiksa admin. Kalau
            ditolak, nominalnya harus tetap disetor. Uang harian ditandai per
            nama saat tutup shift, jangan ditulis di sini.
          </p>
          {countedExpenses.length >= REPEAT_EXPENSE_SHIFT_THRESHOLD - 1 ? (
            <p className="flex items-start gap-2 rounded-xl bg-sun-soft px-3 py-2 text-sm text-[#8a6107]">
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
                resetIdempotencyKey();
                setCategoryId(event.target.value);
                setReceiptPhotoKey(null);
                setConfirmedTwin(false);
                setError(null);
              }}
              required
              disabled={saving || categories!.length === 0}
              className="input-base h-11 rounded-xl pr-8 text-base sm:text-sm"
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
            {selectedCategory &&
            isConsumableExpenseCategoryName(selectedCategory.name) ? (
              <p className="mt-1.5 rounded-xl bg-sun-soft px-3 py-2 text-sm text-[#8a6107]">
                Hanya untuk yang dibeli sendiri pakai uang laci. Kiriman gudang
                jangan ditulis di sini.
              </p>
            ) : null}
          </Field>
          <Field
            label="Untuk apa?"
            htmlFor="expense-description"
            required
          >
            <Input
              id="expense-description"
              value={description}
              onChange={(event) => {
                resetIdempotencyKey();
                setDescription(event.target.value);
              }}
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
                resetIdempotencyKey();
                setAmount(value);
                setConfirmedTwin(false);
                setOverCash(false);
                setConfirmedOverCash(false);
                setError(null);
              }}
              required
              disabled={saving}
            />
          </Field>
          <ProofUploadInput
            value={receiptPhotoKey}
            onChange={(key) => {
              resetIdempotencyKey();
              setReceiptPhotoKey(key);
              setError(null);
            }}
            folder="expenses"
            label={
              receiptRequired
                ? "Foto struk (Wajib)"
                : "Foto struk (Opsional)"
            }
            hint={
              receiptRequired
                ? "Kategori ini mewajibkan foto struk. Ambil foto struk belanja sebelum menyimpan."
                : "Foto struk membantu admin memeriksa pengeluaran. Boleh dikosongkan."
            }
            required={receiptRequired}
            disabled={saving}
          />
          {overCash ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-berry/30 bg-berry-soft p-3 text-sm text-berry">
              <input
                type="checkbox"
                checked={confirmedOverCash}
                onChange={(event) => {
                  setConfirmedOverCash(event.target.checked);
                  setError(null);
                }}
                disabled={saving}
                className="mt-0.5 size-5 shrink-0 accent-[#c05621]"
              />
              <span>
                {formatRupiah(amount)} lebih besar dari uang tunai di laci.
                Centang bila angkanya memang benar.
              </span>
            </label>
          ) : null}
          {twin ? (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-sun/40 bg-sun-soft p-3 text-sm text-[#8a6107]">
              <input
                type="checkbox"
                checked={confirmedTwin}
                onChange={(event) => {
                  setConfirmedTwin(event.target.checked);
                  setError(null);
                }}
                disabled={saving}
                className="mt-0.5 size-5 shrink-0 accent-[#c05621]"
              />
              <span>
                Sudah ada &ldquo;{twin.description}&rdquo;{" "}
                {formatRupiah(twin.amount)}. Centang bila ini memang pengeluaran
                lain.
              </span>
            </label>
          ) : null}
          {aboveLimit ? (
            <div className="rounded-xl border border-sun/40 bg-sun-soft p-3 space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-[#8a6107]">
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
                  onChange={(event) => {
                    resetIdempotencyKey();
                    setLimitReason(event.target.value);
                  }}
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
            Tambah pengeluaran
          </Button>
        </form>
      ) : null}
      {pending > 0 ? (
        <p className="rounded-xl bg-sun-soft px-3 py-2 text-xs text-[#8a6107]">
          {pending} pengeluaran menunggu persetujuan admin.
        </p>
      ) : null}
      {listFirst ? null : list}

      {shiftId && cancelTarget ? (
        <ReversalDialog
          open
          onClose={() => setCancelTarget(null)}
          title="Batalkan pengeluaran"
          description={`${cancelTarget.description} senilai ${formatRupiah(cancelTarget.amount)} akan dibatalkan.`}
          impact={[
            {
              label: "Nominal pengeluaran",
              value: formatRupiah(cancelTarget.amount),
              tone: "danger",
            },
            { label: "Status", value: "PENDING → CANCELLED" },
          ]}
          warning="Pengeluaran yang masih menunggu persetujuan bisa dibatalkan. Kalau salah nominal, batalkan lalu catat ulang."
          warningTone="danger"
          reasonLabel="Alasan pembatalan"
          reasonPlaceholder="mis. Salah input nominal / tidak jadi beli"
          confirmLabel="Batalkan"
          actionTone="danger"
          endpoint={`/api/shifts/${shiftId}/expenses/${cancelTarget.id}/cancel`}
          successMessage="Pengeluaran dibatalkan."
          onSuccess={() => onCancelled?.(cancelTarget.id)}
        />
      ) : null}
    </section>
  );
}
