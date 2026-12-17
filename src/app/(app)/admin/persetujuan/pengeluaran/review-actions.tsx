"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";

/** Tombol setujui/tolak satu pengeluaran PENDING. Menolak wajib beri alasan. */
export function ExpenseReviewActions({
  expenseId,
  amount,
  description,
}: {
  expenseId: string;
  amount: number;
  description: string;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState<"APPROVED" | "REJECTED" | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function submit(decision: "APPROVED" | "REJECTED") {
    if (saving) return;
    setSaving(decision);
    setError(null);
    const result = await apiRequest(`/api/admin/expenses/${expenseId}`, {
      method: "PATCH",
      json: { decision, note: note.trim() || undefined },
    });
    setSaving(null);
    if (!result.ok) {
      if (result.status === 409) {
        toast.error(result.error);
        setRejectOpen(false);
        router.refresh();
        return;
      }
      if (decision === "REJECTED") setError(result.fields?.note ?? result.error);
      else toast.error(result.error);
      return;
    }
    toast.success(decision === "APPROVED" ? "Pengeluaran disetujui." : "Pengeluaran ditolak.");
    setRejectOpen(false);
    router.refresh();
  }

  return (
    <>
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          size="sm"
          variant="secondary"
          className="min-h-11 text-sm sm:min-h-9"
          onClick={() => {
            setNote("");
            setError(null);
            setRejectOpen(true);
          }}
          disabled={saving !== null}
          aria-label={`Tolak pengeluaran ${description}`}
        >
          <X className="size-3.5" />
          Tolak
        </Button>
        <Button
          size="sm"
          className="min-h-11 text-sm sm:min-h-9"
          onClick={() => submit("APPROVED")}
          loading={saving === "APPROVED"}
          disabled={saving !== null}
          aria-label={`Setujui pengeluaran ${description}`}
        >
          <Check className="size-3.5" />
          Setujui
        </Button>
      </div>

      <Modal
        open={rejectOpen}
        onClose={() => {
          if (!saving) setRejectOpen(false);
        }}
        title="Tolak pengeluaran"
        description={`${description} · ${formatRupiah(amount)}. Nominal ini tidak lagi mengurangi kas seharusnya; bila shift sudah ditutup, jadi kekurangan setor staff.`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setRejectOpen(false)}
              disabled={saving !== null}
            >
              Batal
            </Button>
            <Button
              className="flex-1"
              onClick={() => submit("REJECTED")}
              loading={saving === "REJECTED"}
            >
              Tolak pengeluaran
            </Button>
          </div>
        }
      >
        <Field label="Alasan penolakan" htmlFor={`reject-${expenseId}`} required>
          <Textarea
            id={`reject-${expenseId}`}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={200}
            placeholder="mis. Tidak ada bukti pembelian"
            className="min-h-[72px]"
            autoFocus
          />
        </Field>
        {error ? (
          <p role="alert" className="mt-2 flex items-center gap-1.5 text-xs text-berry">
            <CircleAlert className="size-3.5" />
            {error}
          </p>
        ) : null}
      </Modal>
    </>
  );
}
