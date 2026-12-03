"use client";

import { Ban } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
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
  return (
    <ReversalAction
      triggerLabel="Batalkan"
      triggerIcon={<Ban className="size-3.5" />}
      triggerClassName="min-h-11 text-sm sm:min-h-9"
      title="Batalkan pengeluaran"
      description={`${description} senilai ${formatRupiah(amount)} akan dibatalkan.`}
      impact={[
        { label: "Nominal pengeluaran", value: formatRupiah(amount), tone: "danger" },
        { label: "Status", value: "PENDING → CANCELLED" },
      ]}
      warning="Pengeluaran batal tidak mengurangi kas dan tidak perlu disetor. Hanya pengeluaran PENDING pada shift yang masih berjalan."
      warningTone="danger"
      reasonLabel="Alasan pembatalan"
      reasonPlaceholder="mis. Staff salah input nominal"
      confirmLabel="Batalkan"
      actionTone="danger"
      endpoint={`/api/admin/expenses/${expenseId}/cancel`}
      successMessage="Pengeluaran dibatalkan."
    />
  );
}
