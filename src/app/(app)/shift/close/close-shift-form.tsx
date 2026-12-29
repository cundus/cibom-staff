"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Banknote,
  Boxes,
  CircleAlert,
  LockKeyhole,
  PackageOpen,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  AttendanceCapture,
  sendAttendance,
  useAttendanceCapture,
} from "@/components/attendance-capture";
import {
  EMPTY_OUTLET_REQUEST,
  OutletRequestFields,
  toOutletRequestInput,
  type OutletRequestProduct,
} from "@/components/outlet-request-fields";
import { StockExcessConfirm } from "@/components/stock-excess-confirm";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";
import type { OutletMaterial } from "@/queries/outlet-requests";

type StockCountItem = {
  id: string;
  productName: string;
  openingStock: number;
  restockedQty: number;
  soldQty: number;
  remaining: number;
};

const ATTENDANCE_MISSING =
  "Ambil foto absen pulang dulu, atau tulis alasannya.";

export function CloseShiftForm({
  shiftId,
  askAttendance,
  activityKey,
  stock,
  outletRequest,
}: {
  shiftId: string;
  /** `false` bila absen pulang sudah ada (mis. shift dibuka kembali admin). */
  askAttendance: boolean;
  /** Isi shift yang sedang tampil; server menahan bila sudah berubah. */
  activityKey: string;
  stock: StockCountItem[];
  /** Barang yang bisa diminta; kosong bila gudang sudah mengirimnya. */
  outletRequest: {
    products: OutletRequestProduct[];
    materials: OutletMaterial[];
  } | null;
}) {
  const router = useRouter();
  const [closingCash, setClosingCash] = useState(0);
  const [cashTouched, setCashTouched] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [waste, setWaste] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [excessConfirmed, setExcessConfirmed] = useState(false);
  const [notes, setNotes] = useState("");
  const [needsGoods, setNeedsGoods] = useState<boolean | null>(null);
  const [goods, setGoods] = useState(EMPTY_OUTLET_REQUEST);
  const attendance = useAttendanceCapture();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedCounts = stock.map((item) => {
    const raw = counts[item.id];
    const valid = raw !== undefined && raw.trim() !== "" && /^\d+$/.test(raw.trim());
    const value = valid ? Number(raw.trim()) : null;
    const rawWaste = waste[item.id];
    const wasteValid =
      rawWaste === undefined ||
      rawWaste.trim() === "" ||
      /^\d+$/.test(rawWaste.trim());
    const wasteValue =
      !wasteValid || !rawWaste || rawWaste.trim() === ""
        ? 0
        : Number(rawWaste.trim());
    const isRevealed = value !== null && Boolean(revealed[item.id]);
    const expectedRemaining =
      item.openingStock + item.restockedQty - item.soldQty;
    return {
      ...item,
      value,
      wasteValue,
      wasteValid,
      isRevealed,
      expectedRemaining,
      diff:
        value !== null ? value + wasteValue - expectedRemaining : null,
    };
  });
  const allStockCounted = parsedCounts.every((item) => item.value !== null);
  const wasteInvalid = parsedCounts.some((item) => !item.wasteValid);
  const hasWaste = parsedCounts.some((item) => item.wasteValue > 0);
  // Item yang returnya belum diisi tetap dicek lewat angka rusaknya.
  const excessItems = parsedCounts.filter(
    (item) => (item.value ?? 0) + item.wasteValue > item.expectedRemaining,
  );
  const shortItems = parsedCounts.filter(
    (item) => item.isRevealed && item.diff !== null && item.diff < 0,
  );

  /**
   * Sisa sistem baru tampil setelah hitungan fisik diisi, supaya staff tidak
   * menyalin angkanya. Jeda singkat mencegah tombol bergeser saat ditekan.
   */
  function revealItem(id: string) {
    setTimeout(() => setRevealed((prev) => ({ ...prev, [id]: true })), 200);
  }

  function readGoods() {
    return outletRequest
      ? toOutletRequestInput(
          needsGoods ? goods : EMPTY_OUTLET_REQUEST,
          outletRequest.products,
          outletRequest.materials,
        )
      : undefined;
  }

  /** Cek isian dulu; pengiriman menunggu staff memastikan jumlah uangnya. */
  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!cashTouched) {
      setError("Masukkan jumlah uang fisik terlebih dahulu.");
      return;
    }
    if (!allStockCounted) {
      setError("Hitung dan isi sisa stok fisik semua produk terlebih dahulu.");
      return;
    }
    if (wasteInvalid) {
      setError("Jumlah waste harus bilangan bulat 0 atau lebih.");
      return;
    }
    if (excessItems.length > 0 && !excessConfirmed) {
      setRevealed((prev) => ({
        ...prev,
        ...Object.fromEntries(excessItems.map((item) => [item.id, true])),
      }));
      setError(
        `${excessItems[0].productName} lebih dari sisa sistem. Hitung ulang, lalu centang konfirmasi bila memang lebih.`,
      );
      return;
    }
    if (excessItems.length > 0 && !notes.trim()) {
      setError("Tulis catatan shift untuk menjelaskan barang yang lebih.");
      return;
    }
    if (hasWaste && !notes.trim()) {
      setError("Tulis catatan shift untuk menjelaskan barang rusak/waste.");
      return;
    }
    if (outletRequest && needsGoods === null) {
      setError("Jawab dulu apakah butuh barang untuk besok.");
      return;
    }
    const goodsInput = readGoods();
    if (
      needsGoods &&
      goodsInput &&
      goodsInput.products.length + goodsInput.materials.length === 0
    ) {
      setError("Isi jumlah barang untuk besok, atau pilih Tidak butuh barang.");
      return;
    }
    if (askAttendance && !attendance.ready) {
      setError(ATTENDANCE_MISSING);
      return;
    }

    setError(null);
    setConfirmOpen(true);
  }

  async function closeNow() {
    if (submitting) return;
    setSubmitting(true);

    const result = await apiRequest(`/api/shifts/${shiftId}/close`, {
      method: "POST",
      json: {
        closingCash,
        stockCounts: parsedCounts.map((item) => ({
          shiftStockId: item.id,
          physicalStock: item.value!,
          wasteQty: item.wasteValue,
        })),
        stockExcessConfirmed: excessItems.length > 0 ? true : undefined,
        notes: notes.trim() || undefined,
        outletRequest: readGoods(),
        activityKey,
      },
    });

    if (!result.ok) {
      setConfirmOpen(false);
      setError(result.error);
      toast.error(result.error);
      setSubmitting(false);
      if (result.fields?.activityKey) {
        setExcessConfirmed(false);
        router.refresh();
      }
      return;
    }

    // Dikirim setelah shift tertutup supaya gagal kirim tidak menahan setoran;
    // pengingatnya tetap tampil di halaman berikutnya.
    if (askAttendance) {
      const sent = await sendAttendance(shiftId, "OUT", await attendance.collect());
      if (!sent.ok) toast.error(`Absen pulang belum terkirim. ${sent.error}`);
    }

    toast.success("Shift berhasil ditutup. Lihat hasil hitungan kas.");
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
            <p className="text-xs text-muted-foreground">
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
          <p className="mt-1.5 text-xs text-muted-foreground">
            Hitung semua uang tunai di gerobak, lalu tulis jumlahnya. Hasil
            cocok, kurang, atau lebih tampil setelah shift ditutup.
          </p>
        </div>

        <div className="rounded-2xl border border-line bg-[#fffaf3] p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <Boxes className="size-4 text-brand" />
            Hitung retur & waste <span className="text-brand">*</span>
          </p>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            Hitung barang yang tersisa di gerobak. Isi 0 bila habis.
          </p>
          <div className="mt-2.5 max-h-[320px] space-y-2 overflow-y-auto pr-1">
            {parsedCounts.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-line/70 bg-white px-2.5 py-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {item.productName}
                    </p>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {item.isRevealed
                        ? `Sisa sistem ${item.expectedRemaining} pcs · ${item.openingStock} awal${
                            item.restockedQty > 0
                              ? ` + ${item.restockedQty} restock`
                              : ""
                          } − ${item.soldQty} terjual`
                        : "Sisa sistem tampil setelah diisi"}
                    </p>
                  </div>
                  {item.isRevealed && item.diff !== null && item.diff < 0 ? (
                    <span className="shrink-0 rounded-full bg-sun-soft px-2 py-0.5 text-xs font-bold text-[#8a6107]">
                      Kurang {-item.diff}
                    </span>
                  ) : null}
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                      Retur ke dapur
                    </span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100000}
                      value={counts[item.id] ?? ""}
                      onChange={(event) => {
                        setExcessConfirmed(false);
                        setCounts((prev) => ({
                          ...prev,
                          [item.id]: event.target.value,
                        }));
                        setError(null);
                      }}
                      onBlur={() => revealItem(item.id)}
                      placeholder="Fisik"
                      aria-label={`Retur layak jual ${item.productName}`}
                      className="h-11 rounded-lg px-2 text-right text-base sm:text-sm"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                      Rusak / waste
                    </span>
                    <Input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100000}
                      value={waste[item.id] ?? ""}
                      onChange={(event) => {
                        setExcessConfirmed(false);
                        setWaste((prev) => ({
                          ...prev,
                          [item.id]: event.target.value,
                        }));
                        setError(null);
                      }}
                      placeholder="0"
                      aria-label={`Waste ${item.productName}`}
                      className="h-11 rounded-lg px-2 text-right text-base sm:text-sm"
                    />
                  </label>
                </div>
                {item.isRevealed && item.diff !== null && item.diff > 0 ? (
                  <p
                    role="alert"
                    className="mt-2 text-xs leading-relaxed font-semibold text-berry"
                  >
                    Retur + rusak {item.expectedRemaining + item.diff} pcs, lebih
                    dari sisa {item.expectedRemaining} pcs.
                  </p>
                ) : null}
              </div>
            ))}
          </div>
          <StockExcessConfirm
            items={excessItems
              .filter((item) => item.isRevealed)
              .map((item) => ({
                id: item.id,
                productName: item.productName,
                excess: item.diff ?? 0,
              }))}
            checked={excessConfirmed}
            onChange={(checked) => {
              setExcessConfirmed(checked);
              setError(null);
            }}
          />
          {shortItems.length > 0 ? (
            <p className="mt-2 text-xs leading-relaxed text-[#8a6107]">
              {shortItems.length} produk kurang dari sisa sistem. Shift tetap
              bisa ditutup dan selisihnya dilaporkan ke kantor. Tulis alasannya
              di catatan shift bila tahu.
            </p>
          ) : null}
        </div>

        <div className="rounded-2xl border border-line bg-[#fffaf3] p-3.5">
          <p className="flex items-center gap-1.5 text-sm font-bold text-ink">
            <PackageOpen className="size-4 text-brand" />
            Barang untuk besok
            {outletRequest ? <span className="text-brand">*</span> : null}
          </p>
          {outletRequest ? (
            <>
              <div
                role="radiogroup"
                aria-label="Butuh barang untuk besok"
                className="mt-2.5 grid grid-cols-2 gap-2"
              >
                {[
                  { value: true, label: "Minta barang" },
                  { value: false, label: "Tidak butuh barang" },
                ].map((option) => (
                  <button
                    key={option.label}
                    type="button"
                    role="radio"
                    aria-checked={needsGoods === option.value}
                    onClick={() => {
                      setNeedsGoods(option.value);
                      setError(null);
                    }}
                    className={cn(
                      "min-h-11 rounded-xl border px-2 text-sm font-semibold transition",
                      needsGoods === option.value
                        ? "border-brand bg-brand-soft text-brand-dark"
                        : "border-line bg-white text-[#776454] hover:border-[#d8c5b4]",
                    )}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
              {needsGoods ? (
                <div className="mt-3">
                  <OutletRequestFields
                    products={outletRequest.products}
                    materials={outletRequest.materials}
                    value={goods}
                    onChange={(next) => {
                      setGoods(next);
                      setError(null);
                    }}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
              Permintaan dari shift ini sudah dikirim gudang, jadi tidak perlu
              diisi lagi.
            </p>
          )}
        </div>

        <Field
          label="Catatan shift"
          htmlFor="closing-notes"
          optional
          hint="Tulis kejadian penting, mis. barang rusak atau salah kembalian."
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

        {askAttendance ? (
          <div className="rounded-2xl border border-line bg-[#fffaf3] p-3.5">
            <p className="mb-2.5 text-sm font-bold text-ink">
              Foto absen pulang <span className="text-brand">*</span>
            </p>
            <AttendanceCapture capture={attendance} />
          </div>
        ) : null}

        {error && !(error === ATTENDANCE_MISSING && attendance.ready) ? (
          <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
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

        <div className="flex items-start gap-2 rounded-xl bg-[#f8f1e8] px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
          <Banknote className="mt-0.5 size-4 shrink-0 text-[#a38d79]" />
          Setelah shift ditutup, serahkan kas fisik dan sisa stok ke admin untuk diverifikasi.
        </div>
      </div>

      <Modal
        open={confirmOpen}
        onClose={() => {
          if (!submitting) setConfirmOpen(false);
        }}
        title="Uang tunai sudah benar?"
        description="Setelah shift ditutup, jumlah ini tidak bisa kamu ubah lagi."
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              disabled={submitting}
              onClick={() => setConfirmOpen(false)}
            >
              Hitung lagi
            </Button>
            <Button
              className="flex-1"
              loading={submitting}
              onClick={() => void closeNow()}
            >
              Ya, tutup shift
            </Button>
          </div>
        }
      >
        <div className="rounded-2xl bg-[#fff8ef] p-4 text-center">
          <p className="text-sm text-muted-foreground">Uang tunai yang ditulis</p>
          <p className="mt-1 font-display text-3xl font-extrabold text-ink">
            {formatRupiah(closingCash)}
          </p>
        </div>
      </Modal>
    </form>
  );
}
