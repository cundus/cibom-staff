"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Boxes,
  CircleAlert,
  LockKeyhole,
  Scale,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";

type StockCountItem = {
  id: string;
  productName: string;
  remaining: number;
};

export function CloseShiftForm({
  shiftId,
  expectedCash,
  stock,
}: {
  shiftId: string;
  expectedCash: number;
  stock: StockCountItem[];
}) {
  const router = useRouter();
  const [closingCash, setClosingCash] = useState(0);
  const [cashTouched, setCashTouched] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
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

  const parsedCounts = stock.map((item) => {
    const raw = counts[item.id];
    const valid = raw !== undefined && raw.trim() !== "" && /^\d+$/.test(raw.trim());
    const value = valid ? Number(raw.trim()) : null;
    return {
      ...item,
      value,
      diff: value !== null ? value - item.remaining : null,
    };
  });
  const allStockCounted = parsedCounts.every((item) => item.value !== null);
  const stockVarianceItems = parsedCounts.filter(
    (item) => item.diff !== null && item.diff !== 0,
  );

  function fillRecordedStock() {
    const next: Record<string, string> = {};
    for (const item of stock) next[item.id] = String(item.remaining);
    setCounts(next);
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cashTouched) {
      setError("Masukkan jumlah uang fisik terlebih dahulu.");
      return;
    }
    if (!allStockCounted) {
      setError("Hitung dan isi sisa stok fisik semua produk terlebih dahulu.");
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
        stockCounts: parsedCounts.map((item) => ({
          shiftStockId: item.id,
          physicalStock: item.value!,
        })),
        notes: notes.trim() || undefined,
      },
    });

    if (!result.ok) {
      setError(result.error);
      toast.error(result.error);
      setSubmitting(false);
      return;
    }

    toast.success("Shift berhasil ditutup dan menunggu verifikasi setoran.");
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
              Hitung fisik & setoran
            </h2>
            <p className="text-[10px] text-muted-foreground">
              Hitung uang di laci dan sisa barang sebelum serah-terima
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
          <p className="mt-1.5 text-[10px] text-muted-foreground">
            Hitung lembar uang fisik di gerobak. Setoran akhir akan diverifikasi admin.
          </p>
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

        <div className="rounded-2xl border border-line bg-[#fffaf3] p-3.5">
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-bold text-ink">
              <Boxes className="size-3.5 text-brand" />
              Hitung sisa stok fisik <span className="text-brand">*</span>
            </span>
            <button
              type="button"
              onClick={fillRecordedStock}
              className="text-[10px] font-semibold text-brand hover:underline"
            >
              Sesuai catatan
            </button>
          </div>
          <div className="mt-2.5 max-h-[220px] space-y-2 overflow-y-auto pr-1">
            {parsedCounts.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-xl bg-white px-2.5 py-2 border border-line/70"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11px] font-semibold text-ink">
                    {item.productName}
                  </p>
                  <p className="text-[9px] text-muted-foreground">
                    Catatan: {item.remaining} pcs
                    {item.diff !== null && item.diff !== 0 ? (
                      <span
                        className={cn(
                          "ml-1.5 font-semibold",
                          item.diff < 0 ? "text-berry" : "text-[#8a6107]",
                        )}
                      >
                        ({item.diff > 0 ? `+${item.diff}` : item.diff})
                      </span>
                    ) : null}
                  </p>
                </div>
                <Input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100000}
                  value={counts[item.id] ?? ""}
                  onChange={(event) => {
                    setCounts((prev) => ({
                      ...prev,
                      [item.id]: event.target.value,
                    }));
                    setError(null);
                  }}
                  placeholder="Fisik"
                  aria-label={`Stok fisik ${item.productName}`}
                  className="h-9 w-20 rounded-lg px-2 text-right text-[12px]"
                />
              </div>
            ))}
          </div>
          {stockVarianceItems.length > 0 ? (
            <p className="mt-2 text-[10px] text-[#8a6107]">
              Ada selisih stok fisik pada {stockVarianceItems.length} produk. Jelaskan di catatan shift bila barang rusak/retur.
            </p>
          ) : null}
        </div>

        <Field
          label="Catatan shift"
          htmlFor="closing-notes"
          optional
          hint="Tulis alasan jika ada selisih kas/stok atau kejadian penting."
        >
          <Textarea
            id="closing-notes"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="mis. 2 tahu rusak jatuh, kembalian kurang Rp 2.000..."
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
          disabled={!cashTouched || !allStockCounted}
        >
          <LockKeyhole className="size-4" />
          Tutup shift & ajukan setoran
        </Button>

        <div className="flex items-start gap-2 rounded-xl bg-[#f8f1e8] px-3 py-2.5 text-[10px] leading-relaxed text-muted-foreground">
          <Banknote className="mt-0.5 size-3.5 shrink-0 text-[#a38d79]" />
          Setelah shift ditutup, serahkan kas fisik dan sisa stok ke admin untuk diverifikasi.
        </div>
      </div>
    </form>
  );
}
