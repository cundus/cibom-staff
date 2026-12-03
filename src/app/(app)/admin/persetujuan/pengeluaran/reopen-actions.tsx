"use client";

import { RotateCcw } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
import { formatRupiah } from "@/lib/format";

/**
 * Buka kembali keputusan pengeluaran agar bisa disetujui/ditolak ulang (R04).
 * Hanya admin dan hanya sebelum setoran shift diverifikasi.
 */
export function ReopenExpenseReviewActions({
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
      triggerLabel="Buka kembali"
      triggerIcon={<RotateCcw className="size-3.5" />}
      triggerClassName="min-h-11 text-sm sm:min-h-9"
      title="Buka kembali keputusan"
      description={`${description} senilai ${formatRupiah(amount)} akan kembali ke antrian persetujuan.`}
      impact={[
        { label: "Nominal pengeluaran", value: formatRupiah(amount) },
        { label: "Status review", value: "Final → PENDING" },
      ]}
      warning="Keputusan lama beserta catatannya disimpan di audit log. Kewajiban setor dihitung ulang setelah pengeluaran direview lagi."
      reasonLabel="Alasan membuka kembali"
      reasonPlaceholder="mis. Bukti pembelian baru diterima"
      confirmLabel="Buka kembali"
      endpoint={`/api/admin/expenses/${expenseId}/reopen`}
      successMessage="Keputusan dibuka kembali dan masuk antrian persetujuan."
    />
  );
}
