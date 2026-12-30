"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, LockKeyhole } from "lucide-react";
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
} from "@/components/outlet-request-fields";
import { ShiftExpenses } from "@/components/shift-expenses";
import { ShiftWages } from "@/components/shift-wages";
import { StockExcessConfirm } from "@/components/stock-excess-confirm";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { MoneyInput } from "@/components/ui/money-input";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";
import type { ExpenseCategoryOption, ShiftExpense } from "@/queries";
import type { ExtraWagePerson, ShiftWage } from "@/queries/wages";
import type { OutletMaterial } from "@/queries/outlet-requests";

type StockCountItem = {
  id: string;
  productName: string;
  openingStock: number;
  restockedQty: number;
  soldQty: number;
  remaining: number;
};

type Step = 1 | 2 | 3;

const STEPS: Record<Step, { title: string; hint: string }> = {
  1: {
    title: "Apa saja pengeluaran hari ini?",
    hint: "Tulis satu per satu, sekecil apa pun.",
  },
  2: {
    title: "Hitung sisa barang",
    hint: "Hitung yang ada di gerobak. Tulis 0 kalau habis.",
  },
  3: {
    title: "Berapa uang tunai di laci?",
    hint: "Hitung semua uangnya, lalu tulis apa adanya.",
  },
};

const ATTENDANCE_MISSING =
  "Ambil foto absen pulang dulu, atau tulis alasannya.";

/**
 * Tutup shift dalam tiga langkah: pengeluaran, sisa barang, lalu uang tunai.
 * Kas seharusnya baru tampil di laporan setelah uang tunai ditulis dan terkunci.
 */
export function CloseShiftForm({
  shiftId,
  askAttendance,
  activityKey,
  stock,
  expenses,
  expenseCategories,
  wages,
  extraWagePeople,
  showExpenseCreator,
  outletMaterials,
}: {
  shiftId: string;
  /** `false` bila absen pulang sudah ada (mis. shift dibuka kembali admin). */
  askAttendance: boolean;
  /** Isi shift yang sedang tampil; server menahan bila sudah berubah. */
  activityKey: string;
  stock: StockCountItem[];
  expenses: ShiftExpense[];
  expenseCategories: ExpenseCategoryOption[];
  /** Uang harian orang di shift ini; wajib ditandai sebelum lanjut. */
  wages: ShiftWage[];
  extraWagePeople: ExtraWagePerson[];
  showExpenseCreator: boolean;
  /** Bahan pendukung yang bisa diminta; `null` bila gudang sudah mengirimnya. */
  outletMaterials: OutletMaterial[] | null;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(1);
  const [refreshing, startRefresh] = useTransition();
  const [noExpenses, setNoExpenses] = useState(false);
  const [expenseDraft, setExpenseDraft] = useState(false);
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

  const hasExpenses = expenses.some(
    (expense) =>
      expense.status !== "REJECTED" && expense.status !== "CANCELLED",
  );
  const onExpenseDraft = useCallback((hasDraft: boolean) => {
    setExpenseDraft(hasDraft);
    setError(null);
  }, []);

  /** Daftar dan penanda isi shift ikut diperbarui, supaya tutup shift tidak ditahan. */
  function refreshExpenses() {
    setNoExpenses(false);
    setError(null);
    startRefresh(() => router.refresh());
  }

  /** Centang "tidak ada pengeluaran" tidak ikut hilang saat menandai upah. */
  function refreshWages() {
    setError(null);
    startRefresh(() => router.refresh());
  }

  function goTo(next: Step) {
    setError(null);
    setStep(next);
    window.scrollTo({ top: 0 });
  }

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
    return outletMaterials
      ? toOutletRequestInput(
          needsGoods ? goods : EMPTY_OUTLET_REQUEST,
          outletMaterials,
        )
      : undefined;
  }

  function finishExpenses() {
    const undecided = wages.filter((person) => person.status === "NONE");
    if (undecided.length > 0) {
      setError(
        `Tandai dulu uang harian ${undecided.map((person) => person.name).join(", ")}.`,
      );
      return;
    }
    if (expenseDraft) {
      setError(
        "Ada pengeluaran yang belum ditambahkan. Tekan Tambah pengeluaran, atau kosongkan isiannya.",
      );
      return;
    }
    if (!hasExpenses && !noExpenses) {
      setError(
        "Tulis pengeluarannya, atau centang Tidak ada pengeluaran hari ini.",
      );
      return;
    }
    goTo(2);
  }

  function finishStock() {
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
    if (outletMaterials && needsGoods === null) {
      setError("Jawab dulu apakah butuh bahan pendukung untuk besok.");
      return;
    }
    const goodsInput = readGoods();
    if (
      needsGoods &&
      goodsInput &&
      goodsInput.materials.length === 0
    ) {
      setError("Isi jumlah bahan untuk besok, atau pilih Tidak butuh.");
      return;
    }
    goTo(3);
  }

  /** Cek isian dulu; pengiriman menunggu staff memastikan jumlah uangnya. */
  function finishCash() {
    if (!cashTouched) {
      setError("Tulis dulu jumlah uang tunainya. Isi 0 bila tidak ada.");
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

    router.replace(`/shift/selesai/${shiftId}`);
  }

  const qtyInput = "h-12 rounded-xl px-2 text-center text-base font-bold";

  return (
    <div className="space-y-4">
      <div>
        <div className="flex justify-between text-sm font-semibold text-muted-foreground">
          <span>Tutup shift</span>
          <span>Langkah {step} dari 3</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((index) => (
            <span
              key={index}
              className={cn(
                "h-1.5 rounded-full",
                index <= step ? "bg-brand" : "bg-line",
              )}
            />
          ))}
        </div>
        <h1 className="mt-3 font-display text-2xl leading-tight font-extrabold text-ink">
          {STEPS[step].title}
        </h1>
        <p className="text-sm text-muted-foreground">{STEPS[step].hint}</p>
      </div>

      {step === 1 ? (
        <>
          <ShiftWages
            shiftId={shiftId}
            wages={wages}
            extraPeople={extraWagePeople}
            refreshing={refreshing}
            onChanged={refreshWages}
          />
          <ShiftExpenses
            expenses={expenses}
            shiftId={shiftId}
            categories={expenseCategories}
            showCreator={showExpenseCreator}
            listFirst
            onAdded={refreshExpenses}
            onCancelled={refreshExpenses}
            onDraftChange={onExpenseDraft}
          />
          {hasExpenses ? null : (
            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-2xl border border-line bg-white px-4 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                checked={noExpenses}
                onChange={(event) => {
                  setNoExpenses(event.target.checked);
                  setError(null);
                }}
                className="size-5 shrink-0 accent-[#c05621]"
              />
              Tidak ada pengeluaran hari ini
            </label>
          )}
        </>
      ) : null}

      {step === 2 ? (
        <>
          <section className="card p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-2.5 text-center text-xs font-bold text-muted-foreground">
              <span className="text-left">Barang</span>
              <span>Sisa bagus</span>
              <span>Rusak</span>
            </div>
            <div className="divide-y divide-line/70">
              {parsedCounts.map((item) => (
                <div key={item.id} className="py-2.5">
                  <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] items-center gap-2.5">
                    <p className="text-sm font-semibold break-words text-ink">
                      {item.productName}
                    </p>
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
                      aria-label={`Sisa bagus ${item.productName}`}
                      className={qtyInput}
                    />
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
                      aria-label={`Rusak ${item.productName}`}
                      className={qtyInput}
                    />
                  </div>
                  {item.isRevealed && item.diff !== null && item.diff !== 0 ? (
                    <p
                      role={item.diff > 0 ? "alert" : undefined}
                      className={cn(
                        "mt-1.5 text-xs leading-relaxed font-semibold",
                        item.diff > 0 ? "text-berry" : "text-[#8a6107]",
                      )}
                    >
                      {item.diff > 0 ? "Lebih" : "Kurang"} {Math.abs(item.diff)}{" "}
                      dari catatan. Sisa seharusnya {item.expectedRemaining}:{" "}
                      {item.openingStock} awal
                      {item.restockedQty > 0
                        ? ` + ${item.restockedQty} restock`
                        : ""}{" "}
                      − {item.soldQty} terjual.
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
          </section>

          <section className="card p-4">
            <h2 className="text-sm font-bold text-ink">
              Butuh bahan pendukung untuk besok?
            </h2>
            {outletMaterials ? (
              <>
                <div
                  role="radiogroup"
                  aria-label="Butuh bahan pendukung untuk besok"
                  className="mt-2.5 grid grid-cols-2 gap-2"
                >
                  {[
                    { value: true, label: "Minta bahan" },
                    { value: false, label: "Tidak butuh" },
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
                        "min-h-12 rounded-xl border px-2 text-sm font-semibold transition",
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
                      materials={outletMaterials}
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
              <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                Permintaan dari shift ini sudah dikirim gudang, jadi tidak perlu
                diisi lagi.
              </p>
            )}
          </section>

          <Field
            label="Catatan shift"
            htmlFor="closing-notes"
            optional={!hasWaste && excessItems.length === 0}
            required={hasWaste || excessItems.length > 0}
            hint="Wajib bila ada barang rusak atau lebih."
          >
            <Textarea
              id="closing-notes"
              value={notes}
              onChange={(event) => {
                setNotes(event.target.value);
                setError(null);
              }}
              placeholder="mis. 2 tahu rusak karena jatuh"
              maxLength={500}
              className="min-h-[78px]"
            />
          </Field>
        </>
      ) : null}

      {step === 3 ? (
        <>
          <section className="card p-4">
            <label className="field-label" htmlFor="closing-cash">
              Uang tunai yang dihitung
            </label>
            <MoneyInput
              id="closing-cash"
              value={closingCash}
              onValueChange={(value) => {
                setClosingCash(value);
                setCashTouched(value > 0);
                setError(null);
              }}
              size="lg"
            />
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold text-ink">
              <input
                type="checkbox"
                checked={cashTouched && closingCash === 0}
                onChange={(event) => {
                  setClosingCash(0);
                  setCashTouched(event.target.checked);
                  setError(null);
                }}
                className="size-5 shrink-0 accent-[#c05621]"
              />
              Tidak ada uang tunai (Rp0)
            </label>
          </section>

          <div className="rounded-2xl bg-sun-soft px-4 py-3 text-sm leading-relaxed text-[#6b4d08]">
            <p className="font-bold">Cek sekali lagi sebelum lanjut</p>
            <p>
              Setelah shift ditutup, hasilnya tampil dan angka ini tidak bisa
              diubah lagi.
            </p>
          </div>

          {askAttendance ? (
            <section className="card p-4">
              <p className="mb-2.5 text-sm font-bold text-ink">
                Foto absen pulang <span className="text-brand">*</span>
              </p>
              <AttendanceCapture capture={attendance} />
            </section>
          ) : null}
        </>
      ) : null}

      {error && !(error === ATTENDANCE_MISSING && attendance.ready) ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry"
        >
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="flex gap-2.5">
        {step > 1 ? (
          <Button
            variant="secondary"
            size="lg"
            disabled={submitting}
            onClick={() => goTo(step === 3 ? 2 : 1)}
          >
            Kembali
          </Button>
        ) : null}
        {step === 1 ? (
          <Button
            size="lg"
            className="flex-1"
            loading={refreshing}
            onClick={finishExpenses}
          >
            Lanjut ke sisa barang
          </Button>
        ) : step === 2 ? (
          <Button size="lg" className="flex-1" onClick={finishStock}>
            Lanjut ke uang tunai
          </Button>
        ) : (
          <Button
            size="lg"
            className="flex-1"
            loading={submitting}
            onClick={finishCash}
          >
            <LockKeyhole className="size-4" />
            Tutup shift & lihat hasil
          </Button>
        )}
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
    </div>
  );
}
