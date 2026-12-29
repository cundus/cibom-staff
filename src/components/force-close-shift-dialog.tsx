"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardPen, LockKeyhole, ShieldAlert, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { StockExcessConfirm } from "@/components/stock-excess-confirm";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import { Modal } from "@/components/ui/modal";
import { REVERSAL_REASON_MIN } from "@/components/reversal-dialog";
import { apiRequest } from "@/lib/client-api";
import { cn, formatRupiah } from "@/lib/format";

/**
 * Tutup paksa shift yang masih OPEN oleh admin (AUDIT F05), mis. staff
 * berhenti mendadak atau tidak bisa mengakses akunnya. Admin mengisi kas fisik
 * dan sisa barang, lalu shift masuk antrian verifikasi setoran. Sisa barang
 * boleh dikosongkan bila gerobaknya belum kembali ("belum dihitung").
 *
 * Dipakai di detail shift dan kartu Live Shift Berjalan (H09).
 */
export function ForceCloseShiftDialog(props: DialogProps) {
  return <ShiftCountDialog {...props} mode="force" />;
}

/**
 * Isi uang dan sisa barang shift yang ditutup sistem jam 00.00. Uang tidak
 * terisi lebih dulu supaya admin benar-benar menghitungnya.
 */
export function CompleteShiftDialog(props: DialogProps) {
  return <ShiftCountDialog {...props} mode="complete" />;
}

type DialogProps = {
  shiftId: string;
  staffName: string;
  expectedCash: number;
  stock: { id: string; productName: string; remaining: number }[];
  triggerLabel?: string;
  triggerClassName?: string;
};

function ShiftCountDialog({
  shiftId,
  staffName,
  expectedCash,
  stock,
  mode,
  triggerLabel = mode === "force" ? "Tutup paksa shift" : "Lengkapi shift",
  triggerClassName,
}: DialogProps & { mode: "force" | "complete" }) {
  const isForce = mode === "force";
  const initialCash = isForce ? expectedCash : 0;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [closingCash, setClosingCash] = useState(initialCash);
  const [noCash, setNoCash] = useState(false);
  const [counts, setCounts] = useState<
    Record<string, { returned?: string; waste?: string }>
  >({});
  const [excessConfirmed, setExcessConfirmed] = useState(false);
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const difference = closingCash - expectedCash;

  const rows = stock.map((item) => {
    const returned = counts[item.id]?.returned ?? "";
    const waste = counts[item.id]?.waste ?? "";
    return {
      ...item,
      returned,
      waste,
      diff: Number(returned) + Number(waste) - item.remaining,
    };
  });
  const excessRows = rows.filter((row) => row.returned && row.diff > 0);
  const isCounting = rows.some((row) => row.returned || row.waste);

  function setCount(id: string, field: "returned" | "waste", text: string) {
    setExcessConfirmed(false);
    setCounts((current) => ({
      ...current,
      [id]: { ...current[id], [field]: text.replace(/\D/g, "") },
    }));
    setError(null);
  }

  /** Pesan bila hitungan barang belum benar; `null` bila sudah boleh disimpan. */
  function countError() {
    if (!isCounting) return null;
    const missing = rows.find((row) => !row.returned);
    if (missing) {
      return `Isi retur ${missing.productName} (0 bila habis), atau kosongkan semua bila barang belum dihitung.`;
    }
    if (excessRows.length > 0 && !excessConfirmed) {
      return `${excessRows[0].productName} lebih dari sisa. Hitung ulang, lalu centang konfirmasi bila memang lebih.`;
    }
    if (excessRows.length > 0 && !notes.trim()) {
      return "Tulis catatan shift untuk menjelaskan barang yang lebih.";
    }
    if (rows.some((row) => Number(row.waste) > 0) && !notes.trim()) {
      return "Tulis catatan shift untuk menjelaskan barang rusak.";
    }
    return null;
  }

  function openModal() {
    setClosingCash(initialCash);
    setNoCash(false);
    setCounts({});
    setExcessConfirmed(false);
    setNotes("");
    setReason("");
    setError(null);
    setOpen(true);
  }

  async function submit() {
    if (saving) return;
    const invalidCount = countError();
    if (invalidCount) {
      setError(invalidCount);
      return;
    }
    if (!isForce && closingCash === 0 && !noCash) {
      setError("Isi uang tunai, atau centang bila memang tidak ada uangnya.");
      return;
    }
    const trimmed = reason.trim();
    if (isForce && trimmed.length < REVERSAL_REASON_MIN) {
      setError(`Tulis alasan minimal ${REVERSAL_REASON_MIN} karakter.`);
      return;
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest(`/api/admin/shifts/${shiftId}/${isForce ? "force-close" : "complete"}`, {
      method: "POST",
      json: {
        closingCash,
        stockCounts: isCounting
          ? rows.map((row) => ({
              shiftStockId: row.id,
              physicalStock: Number(row.returned),
              wasteQty: Number(row.waste),
            }))
          : undefined,
        stockExcessConfirmed: excessRows.length > 0 ? true : undefined,
        notes: notes.trim() || undefined,
        reason: isForce ? trimmed : undefined,
      },
    });
    setSaving(false);

    if (!result.ok) {
      setError(result.fields?.reason ?? result.error);
      return;
    }

    toast.success(
      isForce
        ? "Shift ditutup paksa dan menunggu verifikasi setoran."
        : "Shift sudah lengkap dan menunggu verifikasi setoran.",
    );
    setOpen(false);
    router.refresh();
  }

  return (
    <>
      <Button
        variant={isForce ? "danger" : "primary"}
        size="sm"
        className={cn("min-h-11 sm:min-h-9", triggerClassName)}
        onClick={openModal}
        aria-label={`${triggerLabel} ${staffName}`}
      >
        {isForce ? (
          <ShieldAlert className="size-3.5" />
        ) : (
          <ClipboardPen className="size-3.5" />
        )}
        {triggerLabel}
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title={isForce ? "Tutup paksa shift" : "Lengkapi shift"}
        description={
          isForce
            ? `Tutup shift ${staffName} meskipun staff tidak bisa menutupnya sendiri.`
            : `Isi uang tunai dan sisa barang shift ${staffName}.`
        }
        size="sm"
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
            <Button
              variant={isForce ? "danger" : "primary"}
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={saving}
            >
              {isForce ? "Tutup paksa" : "Simpan"}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          {isForce ? (
            <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-sm leading-relaxed text-berry">
              <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
              <span>
                Shift langsung ditutup dan masuk antrian verifikasi setoran.
                Tindakan ini tercatat di audit log beserta alasannya.
              </span>
            </div>
          ) : null}

          <div className="space-y-1 rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Kas seharusnya</span>
              <span className="font-bold text-ink">
                {formatRupiah(expectedCash)}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-muted-foreground">Kas fisik dihitung</span>
              <span className="font-semibold text-ink">
                {formatRupiah(closingCash)}
              </span>
            </div>
          </div>

          <Field
            label="Uang tunai fisik dihitung"
            htmlFor={`force-close-cash-${shiftId}`}
            required
          >
            <MoneyInput
              id={`force-close-cash-${shiftId}`}
              value={closingCash}
              onValueChange={(value) => {
                setClosingCash(value);
                setError(null);
              }}
            />
          </Field>
          {!isForce && closingCash === 0 ? (
            <label className="flex min-h-11 items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={noCash}
                onChange={(event) => {
                  setNoCash(event.target.checked);
                  setError(null);
                }}
                className="size-5 shrink-0 accent-brand"
              />
              Memang tidak ada uang tunai (Rp 0)
            </label>
          ) : null}

          {isForce || closingCash > 0 || noCash ? (
            <div
              className={cn(
                "flex items-center justify-between rounded-xl px-3 py-2 text-sm",
                difference === 0
                  ? "bg-leaf-soft text-leaf"
                  : difference > 0
                    ? "bg-sun-soft text-[#81631b]"
                    : "bg-berry-soft text-berry",
              )}
            >
              <span className="font-semibold">
                {difference === 0
                  ? "Kas sesuai"
                  : difference > 0
                    ? "Kas lebih"
                    : "Kas kurang"}
              </span>
              <span className="font-display font-extrabold">
                {difference > 0 ? "+" : ""}
                {formatRupiah(difference)}
              </span>
            </div>
          ) : null}

          {rows.length > 0 ? (
            <section>
              <h3 className="text-sm font-bold text-ink">Sisa barang</h3>
              <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                Hitung barang yang kembali. Kosongkan semua bila gerobaknya
                belum kembali; shift ditandai belum dihitung dan sisanya tidak
                masuk stok.
              </p>
              <ul className="mt-2 space-y-2">
                {rows.map((row) => (
                  <li
                    key={row.id}
                    className="rounded-xl border border-line bg-white p-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold break-words text-ink">
                          {row.productName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Sisa seharusnya {row.remaining} pcs
                        </p>
                      </div>
                      {row.returned && row.diff !== 0 ? (
                        <span
                          className={cn(
                            "shrink-0 rounded-full px-2 py-0.5 text-xs font-bold",
                            row.diff > 0
                              ? "bg-berry-soft text-berry"
                              : "bg-sun-soft text-[#8a6107]",
                          )}
                        >
                          {row.diff > 0
                            ? `Lebih ${row.diff}`
                            : `Kurang ${-row.diff}`}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {(
                        [
                          ["returned", "Retur (masih bagus)"],
                          ["waste", "Rusak"],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="block">
                          <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                            {label}
                          </span>
                          <Input
                            type="text"
                            inputMode="numeric"
                            autoComplete="off"
                            maxLength={5}
                            value={row[field]}
                            onChange={(event) =>
                              setCount(row.id, field, event.target.value)
                            }
                            aria-label={`${label} ${row.productName}`}
                            className="h-11 px-2 text-right"
                          />
                        </label>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
              <StockExcessConfirm
                items={excessRows.map((row) => ({
                  id: row.id,
                  productName: row.productName,
                  excess: row.diff,
                }))}
                checked={excessConfirmed}
                onChange={(checked) => {
                  setExcessConfirmed(checked);
                  setError(null);
                }}
              />
            </section>
          ) : null}

          <Field
            label="Catatan shift"
            htmlFor={`force-close-notes-${shiftId}`}
            optional
            hint="Boleh diisi kondisi kas, stok, atau kejadian saat penutupan."
          >
            <Textarea
              id={`force-close-notes-${shiftId}`}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              placeholder={
                isForce
                  ? "mis. Staff berhenti mendadak, kas dan stok dihitung admin"
                  : "mis. Dihitung bersama staff keesokan paginya"
              }
              className="min-h-[68px]"
            />
          </Field>

          {isForce ? (
            <Field
              label="Alasan tutup paksa"
              htmlFor={`force-close-reason-${shiftId}`}
              required
              hint={`Minimal ${REVERSAL_REASON_MIN} karakter.`}
            >
              <Textarea
                id={`force-close-reason-${shiftId}`}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                }}
                maxLength={300}
                placeholder="mis. Staff berhenti mendadak dan tidak bisa menutup shift"
                className="min-h-[72px]"
              />
            </Field>
          ) : null}

          {error ? (
            <p
              role="alert"
              className="flex items-center gap-1.5 text-sm font-semibold text-berry"
            >
              <LockKeyhole className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
