"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  CircleAlert,
  LockKeyhole,
  Scale,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";

export function CloseShiftForm({
  shiftId,
  expectedCash,
}: {
  shiftId: string;
  expectedCash: number;
}) {
  const router = useRouter();
  const [closingCash, setClosingCash] = useState(0);
  const [cashTouched, setCashTouched] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const difference = closingCash - expectedCash;
  const differenceLabel =
    difference === 0
      ? "Kas sudah sesuai"
      : difference > 0
        ? "Kas lebih"
        : "Kas kurang";

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cashTouched) {
      setError("Masukkan jumlah uang fisik terlebih dahulu.");
      return;
    }

    setSubmitting(true);
    setError(null);

    const result = await apiRequest<{
      shiftId: string;
      totalSales: number;
      expectedCash: number;
      closingCash: number;
      cashDifference: number;
    }>(`/api/shifts/${shiftId}/close`, {
      method: "POST",
      json: {
        closingCash,
        notes: notes.trim() || undefined,
      },
    });

    if (!result.ok) {
      setError(result.error);
      toast.error(result.error);
      setSubmitting(false);
      return;
    }

    toast.success("Shift berhasil ditutup.");
    router.replace(`/shifts/${shiftId}?closed=1`);
    router.refresh();
  }

  return (
    <form onSubmit={handleSubmit} className="card overflow-hidden">
      <div className="border-b border-line/80 px-4 py-4 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="grid size-8 place-items-center rounded-xl bg-brand-soft text-brand-dark">
            <Wallet className="size-4" />
          </span>
          <div>
            <h2 className="font-display text-base font-bold text-ink">
              Hitung uang fisik
            </h2>
            <p className="text-[10px] text-muted-foreground">
              Masukkan semua uang cash di gerobak
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4 sm:p-5">
        <div>
          <label className="field-label" htmlFor="closing-cash">
            Uang tunai di kas sekarang <span className="text-brand">*</span>
          </label>
          <MoneyInput
            id="closing-cash"
            value={closingCash}
            onValueChange={(value) => {
              setClosingCash(value);
              setCashTouched(true);
              setError(null);
            }}
            size="lg"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setClosingCash(expectedCash);
                setCashTouched(true);
                setError(null);
              }}
              className="text-[10px] font-semibold text-brand transition hover:text-brand-dark"
            >
              Isi sesuai hitungan sistem ({formatRupiah(expectedCash)})
            </button>
            <span className="text-[10px] text-muted-foreground">Uang fisik, bukan omzet</span>
          </div>
        </div>

        <div
          className={cn(
            "rounded-2xl border px-3.5 py-3.5",
            !cashTouched
              ? "border-line bg-[#fffaf3]"
              : difference === 0
                ? "border-leaf/15 bg-leaf-soft"
                : difference > 0
                  ? "border-sun/30 bg-sun-soft"
                  : "border-berry/15 bg-berry-soft",
          )}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Scale
                className={cn(
                  "size-4",
                  !cashTouched
                    ? "text-muted-foreground"
                    : difference === 0
                      ? "text-leaf"
                      : difference > 0
                        ? "text-[#a77505]"
                        : "text-berry",
                )}
              />
              <div>
                <p
                  className={cn(
                    "text-[11px] font-bold",
                    !cashTouched
                      ? "text-muted-foreground"
                      : difference === 0
                        ? "text-leaf"
                        : difference > 0
                          ? "text-[#81631b]"
                          : "text-berry",
                  )}
                >
                  {cashTouched ? differenceLabel : "Selisih kas"}
                </p>
                {!cashTouched ? (
                  <p className="mt-0.5 text-[9px] text-muted-foreground">
                    Akan dihitung setelah uang diisi
                  </p>
                ) : null}
              </div>
            </div>
            <p
              className={cn(
                "font-display text-lg font-extrabold",
                !cashTouched
                  ? "text-[#b4a493]"
                  : difference === 0
                    ? "text-leaf"
                    : difference > 0
                      ? "text-[#81631b]"
                      : "text-berry",
              )}
            >
              {cashTouched
                ? `${difference > 0 ? "+" : ""}${formatRupiah(difference)}`
                : "—"}
            </p>
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-current/10 pt-2 text-[10px]">
            <span className="text-muted-foreground">Kas seharusnya</span>
            <span className="font-semibold text-ink">
              {formatRupiah(expectedCash)}
            </span>
          </div>
        </div>

        <Field
          label="Catatan shift"
          htmlFor="closing-notes"
          optional
          hint="Tulis alasan jika ada selisih kas atau kejadian penting."
        >
          <Textarea
            id="closing-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="mis. ada uang kembalian yang kurang Rp 2.000..."
            maxLength={500}
            className="min-h-[78px]"
          />
        </Field>

        {error ? (
          <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-[11px] leading-relaxed text-berry">
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={submitting}
          disabled={!cashTouched}
        >
          <LockKeyhole className="size-4" />
          Tutup shift & simpan
        </Button>

        <div className="flex items-start gap-2 rounded-xl bg-[#f8f1e8] px-3 py-2.5 text-[10px] leading-relaxed text-muted-foreground">
          <Banknote className="mt-0.5 size-3.5 shrink-0 text-[#a38d79]" />
          Setelah shift ditutup, transaksi di shift ini tidak bisa diubah. Pastikan
          hitungan uang sudah benar.
        </div>
      </div>
    </form>
  );
}
