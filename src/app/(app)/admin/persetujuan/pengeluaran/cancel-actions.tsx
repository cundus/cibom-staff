"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { apiRequest } from "@/lib/client-api";
import { formatRupiah } from "@/lib/format";

/** Admin membatalkan pengeluaran PENDING (R07). */
export function CancelExpenseActions({
  expenseId,
  description,
  amount,
}: {
  expenseId: string;
  description: string;
  amount: number;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (saving) return;
    const trimmed = reason.trim();
    if (trimmed.length < 10) {
      setError("Tulis alasan minimal 10 karakter.");
      return;
    }
    setSaving(true);
    setError(null);
    const result = await apiRequest(
      `/api/admin/expenses/${expenseId}/cancel`,
      { method: "PATCH", json: { reason: trimmed } },
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.fields?.reason ?? result.error);
      return;
    }
    setOpen(false);
    setReason("");
    toast.success("Pengeluaran dibatalkan.");
    router.refresh();
  }

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => {
          setReason("");
          setError(null);
          setOpen(true);
        }}
      >
        <Ban className="size-3.5" />
        Batalkan
      </Button>

      <Modal
        open={open}
        onClose={() => {
          if (!saving) setOpen(false);
        }}
        title="Batalkan pengeluaran"
        description={`${description} senilai ${formatRupiah(amount)} akan dibatalkan.`}
        size="sm"
        footer={
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Kembali
            </Button>
            <Button
              variant="danger"
              className="flex-1"
              onClick={submit}
              loading={saving}
              disabled={saving}
            >
              Batalkan
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="flex items-start gap-2 rounded-xl bg-berry-soft px-3 py-2.5 text-[11px] leading-relaxed text-berry">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>
              Pengeluaran batal tidak mengurangi kas dan tidak perlu disetor.
              Hanya pengeluaran PENDING pada shift yang masih berjalan.
            </span>
          </div>
          <Field label="Alasan pembatalan" htmlFor="admin-expense-cancel-reason" required>
            <Textarea
              id="admin-expense-cancel-reason"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              maxLength={300}
              placeholder="mis. Staff salah input nominal"
              className="min-h-[72px]"
              autoFocus
            />
          </Field>
          {error ? (
            <p role="alert" className="text-[11px] font-semibold text-berry">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  );
}
