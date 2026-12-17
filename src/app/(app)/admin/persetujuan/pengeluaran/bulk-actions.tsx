"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { useBulkSelection } from "@/components/bulk-selection";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import {
  formatBulkToastMessage,
  type BulkApprovalResult,
} from "@/lib/bulk-approval";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";

type Decision = "APPROVED" | "REJECTED";

/**
 * Aksi massal persetujuan pengeluaran: setujui atau tolak beberapa pengeluaran
 * PENDING sekaligus dengan satu catatan/alasan.
 */
export function ExpenseBulkActions({
  items,
}: {
  items: { id: string; amount: number; businessUnitName?: string | null }[];
}) {
  const router = useRouter();
  const { selectedIds, selectedSet, selectedCount, clear } = useBulkSelection();
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedTotal = useMemo(
    () =>
      items.reduce(
        (sum, item) => (selectedSet.has(item.id) ? sum + item.amount : sum),
        0,
      ),
    [items, selectedSet],
  );

  const selectedUnits = useMemo(() => {
    const units = new Set<string>();
    for (const item of items) {
      if (selectedSet.has(item.id) && item.businessUnitName) {
        units.add(item.businessUnitName);
      }
    }
    return [...units];
  }, [items, selectedSet]);

  function openModal(next: Decision) {
    setNote("");
    setError(null);
    setDecision(next);
  }

  function closeModal() {
    if (!saving) setDecision(null);
  }

  async function submit() {
    if (!decision || saving) return;
    const trimmedNote = note.trim();
    if (decision === "REJECTED" && !trimmedNote) {
      setError("Tulis alasan penolakan.");
      return;
    }

    setSaving(true);
    setError(null);
    const result = await apiRequest<BulkApprovalResult>(
      "/api/admin/expenses/bulk",
      {
        method: "POST",
        json: {
          ids: selectedIds,
          decision,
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
      "pengeluaran",
      decision === "APPROVED" ? "disetujui" : "ditolak",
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
      setDecision(null);
      setNote("");
      clear();
      router.refresh();
    }
  }

  if (selectedCount === 0) return null;

  return (
    <>
      <div className="flex flex-col gap-3 rounded-2xl border border-brand/30 bg-[#fff8ef] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm font-semibold text-ink">
          {selectedCount} pengeluaran dipilih ·{" "}
          <span className="font-display font-extrabold">
            {formatRupiah(selectedTotal)}
          </span>
          {selectedUnits.length > 0 ? (
            <span className="ml-1.5 text-xs font-medium text-muted-foreground">
              ({selectedUnits.join(", ")})
            </span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={clear} disabled={saving}>
            Batal pilih
          </Button>
          <Button
            variant="danger"
            size="sm"
            onClick={() => openModal("REJECTED")}
            disabled={saving}
          >
            <X className="size-3.5" />
            Tolak semua
          </Button>
          <Button
            size="sm"
            onClick={() => openModal("APPROVED")}
            disabled={saving}
          >
            <Check className="size-3.5" />
            Setujui semua
          </Button>
        </div>
      </div>

      <Modal
        open={decision !== null}
        onClose={closeModal}
        title={
          decision === "REJECTED"
            ? "Tolak pengeluaran"
            : "Setujui pengeluaran"
        }
        description={
          decision === "REJECTED"
            ? `${selectedCount} pengeluaran akan ditolak. Pengeluaran yang ditolak menjadi kekurangan setor staff.`
            : `${selectedCount} pengeluaran akan disetujui dan mengurangi kewajiban setor staff.`
        }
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
              variant={decision === "REJECTED" ? "danger" : "primary"}
              className="flex-1"
              onClick={() => void submit()}
              loading={saving}
              disabled={saving}
            >
              {decision === "REJECTED"
                ? "Tolak semua"
                : `Setujui ${selectedCount} pengeluaran`}
            </Button>
          </div>
        }
      >
        <div className="space-y-3.5">
          <div className="flex items-center justify-between rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
            <span className="text-muted-foreground">Total nominal</span>
            <span className="font-bold text-ink">
              {formatRupiah(selectedTotal)}
            </span>
          </div>
          {selectedUnits.length > 0 ? (
            <div className="flex items-center justify-between rounded-xl bg-[#fff8ef] px-3.5 py-2.5 text-sm">
              <span className="text-muted-foreground">Unit usaha</span>
              <span className="font-semibold text-ink">
                {selectedUnits.join(", ")}
              </span>
            </div>
          ) : null}
          <Field
            label={
              decision === "REJECTED" ? "Alasan penolakan" : "Catatan"
            }
            htmlFor="expense-bulk-note"
            required={decision === "REJECTED"}
            optional={decision === "APPROVED"}
          >
            <Textarea
              id="expense-bulk-note"
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                setError(null);
              }}
              maxLength={200}
              placeholder={
                decision === "REJECTED"
                  ? "mis. Nota tidak sesuai / pengeluaran tidak diizinkan"
                  : "mis. Sesuai nota dan batas pengeluaran shift"
              }
              className="min-h-[72px]"
            />
          </Field>
        </div>
        {error ? (
          <p
            role="alert"
            className="mt-2 flex items-center gap-1.5 text-xs text-berry"
          >
            <CircleAlert className="size-3.5" />
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
