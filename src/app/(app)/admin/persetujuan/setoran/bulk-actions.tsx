"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { useBulkSelection } from "@/components/bulk-selection";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  formatBulkToastMessage,
  type BulkApprovalResult,
} from "@/lib/bulk-approval";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah, jakartaDateKey } from "@/lib/format";

type SettlementItem = {
  id: string;
  staffName: string;
  branchName: string;
  businessUnitName?: string | null;
  closingCash: number;
  finalObligation: number;
};

/**
 * Aksi massal verifikasi setoran shift: terima kas aktual beberapa shift
 * sekaligus. Bila kas dihitung berbeda dari kewajiban setor, catatan wajib
 * diisi agar selisih terjelaskan.
 */
export function SettlementBulkActions({
  items,
}: {
  items: SettlementItem[];
}) {
  const router = useRouter();
  const { selectedSet, selectedCount, clear } = useBulkSelection();
  const [open, setOpen] = useState(false);
  const [receivedDate, setReceivedDate] = useState(() => jakartaDateKey());
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedItems = useMemo(
    () => items.filter((item) => selectedSet.has(item.id)),
    [items, selectedSet],
  );

  const totalClosingCash = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.closingCash, 0),
    [selectedItems],
  );

  const totalObligation = useMemo(
    () => selectedItems.reduce((sum, item) => sum + item.finalObligation, 0),
    [selectedItems],
  );

  const diffCount = useMemo(
    () =>
      selectedItems.filter(
        (item) => item.closingCash !== item.finalObligation,
      ).length,
    [selectedItems],
  );

  function openModal() {
    setReceivedDate(jakartaDateKey());
    setNote("");
    setError(null);
    setOpen(true);
  }

  function closeModal() {
    if (!saving) setOpen(false);
  }

  async function submit() {
    if (saving) return;
    const trimmedNote = note.trim();
    if (diffCount > 0 && !trimmedNote) {
      setError("Tulis catatan untuk menjelaskan selisih setoran.");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest<BulkApprovalResult>(
      "/api/admin/shifts/settlement/bulk",
      {
        method: "POST",
        json: {
          items: selectedItems.map((item) => ({
            shiftId: item.id,
            actualSettlement: item.closingCash,
          })),
          receivedDate: receivedDate || undefined,
          note: trimmedNote || undefined,
        },
      },
    );
    setSaving(false);

    if (!result.ok) {
      setError(result.fields?.note ?? result.error);
      return;
    }

    const message = formatBulkToastMessage(
      "setoran shift",
      "diverifikasi",
      result.data,
    );
    if (result.data.failed.length === 0) {
      toast.success(message);
    } else if (result.data.succeeded.length === 0) {
      toast.error(message);
    } else {
      toast.warning(message);
    }

    if (
      result.data.succeeded.length > 0 ||
      result.data.failed.length > 0
    ) {
      setOpen(false);
      clear();
      router.refresh();
    }
  }

  if (selectedCount === 0) return null;

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-brand/30 bg-[#fff8ef] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-semibold text-ink">
          {selectedCount} shift dipilih · Total kas{" "}
          <span className="font-display font-extrabold">
            {formatRupiah(totalClosingCash)}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={clear} disabled={saving}>
            Batal pilih
          </Button>
          <Button size="sm" onClick={openModal} disabled={saving}>
            <Check className="size-3.5" />
            Terima setoran ({selectedCount})
          </Button>
        </div>
      </div>

      <Modal
        open={open}
        onClose={closeModal}
        title="Terima setoran beberapa shift"
        description={`Verifikasi kas aktual untuk ${selectedCount} shift sekaligus menggunakan tanggal uang diterima yang sama.`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={closeModal}
              disabled={saving}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={() => void submit()}
              loading={saving}
              disabled={saving}
            >
              Terima {selectedCount} setoran
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="space-y-1 rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Jumlah shift</span>
              <span className="font-bold text-ink">{selectedCount}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">
                Total kewajiban setor
              </span>
              <span className="font-semibold text-ink">
                {formatRupiah(totalObligation)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Total kas diterima</span>
              <span className="font-semibold text-ink">
                {formatRupiah(totalClosingCash)}
              </span>
            </div>
          </div>

          {diffCount > 0 ? (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl bg-sun-soft px-3.5 py-2.5 text-xs font-medium text-[#81631b]"
            >
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                {diffCount} shift memiliki selisih antara kas dihitung dan
                kewajiban setor, sehingga catatan wajib diisi.
              </span>
            </div>
          ) : null}

          <Field
            label="Tanggal uang diterima"
            htmlFor="settlement-bulk-received"
            hint="Default hari ini (WIB). Ubah ke tanggal sebenarnya bila uang disetor H+1/H+2."
          >
            <Input
              id="settlement-bulk-received"
              type="date"
              value={receivedDate}
              onChange={(event) => setReceivedDate(event.target.value)}
            />
          </Field>

          <Field
            label="Catatan serah-terima"
            htmlFor="settlement-bulk-note"
            required={diffCount > 0}
            optional={diffCount === 0}
          >
            <Textarea
              id="settlement-bulk-note"
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setError(null);
              }}
              maxLength={300}
              placeholder={
                diffCount > 0
                  ? "mis. Selisih dipotong dari komisi staff"
                  : "mis. Uang sudah diterima lengkap"
              }
              className="min-h-[72px]"
            />
          </Field>

          <ul className="max-h-40 space-y-1 overflow-y-auto rounded-xl border border-line bg-white px-3 py-2 text-xs">
            {selectedItems.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-3"
              >
                <span className="min-w-0 truncate text-muted-foreground">
                  {item.staffName} · {item.branchName}
                  {item.businessUnitName ? ` · ${item.businessUnitName}` : ""}
                </span>
                <span className="shrink-0 font-semibold text-ink">
                  {formatRupiah(item.closingCash)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {error ? (
          <p
            role="alert"
            className="mt-2 flex items-start gap-1.5 text-xs text-berry"
          >
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" />
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
