"use client";

import { RotateCcw } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
import { formatRupiah } from "@/lib/format";

/**
 * Buka kembali rekonsiliasi QRIS agar bisa dicocokkan ulang (R05). Hanya admin
 * dan hanya sebelum setoran shift diverifikasi.
 */
export function ReopenQrisReviewActions({
  transactionId,
  invoiceNumber,
  total,
}: {
  transactionId: string;
  invoiceNumber: string;
  total: number;
}) {
  return (
    <ReversalAction
      triggerLabel="Buka kembali"
      triggerIcon={<RotateCcw className="size-3.5" />}
      triggerClassName="min-h-11 text-sm sm:min-h-9"
      title="Buka kembali rekonsiliasi"
      description={`${invoiceNumber} senilai ${formatRupiah(total)} akan kembali ke antrian rekonsiliasi QRIS.`}
      impact={[
        { label: "Nominal transaksi", value: formatRupiah(total) },
        { label: "Status QRIS", value: "Final → PENDING" },
      ]}
      warning="Keputusan dan catatan lama disimpan di audit log. Kewajiban setor dihitung ulang setelah rekonsiliasi selesai lagi."
      reasonLabel="Alasan membuka kembali"
      reasonPlaceholder="mis. Mutasi ternyata masuk dengan nominal berbeda"
      confirmLabel="Buka kembali"
      endpoint={`/api/admin/transactions/${transactionId}/qris/reopen`}
      successMessage="Rekonsiliasi QRIS dibuka kembali."
    />
  );
}
