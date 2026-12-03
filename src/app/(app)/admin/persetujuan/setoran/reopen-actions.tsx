"use client";

import { RotateCcw } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
import { formatRupiah } from "@/lib/format";

/**
 * Buka kembali setoran yang sudah `VERIFIED` agar nominalnya bisa dikoreksi
 * (R06). Shift tetap tutup; hanya status setoran yang kembali ke antrian.
 */
export function ReopenSettlementActions({
  shiftId,
  staffName,
  actualSettlement,
  finalObligation,
}: {
  shiftId: string;
  staffName: string;
  actualSettlement: number;
  finalObligation: number;
}) {
  return (
    <ReversalAction
      triggerLabel="Buka kembali"
      triggerIcon={<RotateCcw className="size-3.5" />}
      triggerClassName="min-h-11 text-sm sm:min-h-9"
      title="Buka kembali setoran"
      description={`Setoran ${staffName} akan dikembalikan ke antrian verifikasi.`}
      impact={[
        { label: "Setoran lama", value: formatRupiah(actualSettlement) },
        { label: "Wajib setor", value: formatRupiah(finalObligation) },
        { label: "Status setoran", value: "VERIFIED → PENDING" },
      ]}
      warning="Nilai setoran lama beserta catatannya disimpan di audit log. Shift tetap tutup dan harus diverifikasi ulang."
      reasonLabel="Alasan membuka kembali"
      reasonPlaceholder="mis. Nominal setoran salah input Rp 50.000"
      confirmLabel="Buka kembali"
      endpoint={`/api/admin/shifts/${shiftId}/settlement/reopen`}
      successMessage="Setoran dikembalikan ke antrian verifikasi."
    />
  );
}
