"use client";

import { Ban } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";

/**
 * Batalkan shift yang salah dibuka sebelum ada transaksi/pengeluaran (R08).
 * Shift disimpan sebagai CANCELLED dan tidak dihitung di laporan.
 */
export function CancelShiftActions({
  shiftId,
  staffName,
}: {
  shiftId: string;
  staffName: string;
}) {
  return (
    <ReversalAction
      triggerLabel="Batalkan shift"
      triggerIcon={<Ban className="size-3.5" />}
      triggerVariant="danger"
      title="Batalkan shift"
      description={`Shift ${staffName} akan dibatalkan. Shift tetap tersimpan sebagai riwayat.`}
      impact={[
        { label: "Status shift", value: "OPEN → CANCELLED" },
        { label: "Laporan", value: "Tidak dihitung" },
      ]}
      warning="Hanya bisa jika belum ada transaksi atau pengeluaran. Stok awal diabaikan dan staff bisa langsung membuka shift baru."
      warningTone="danger"
      reasonLabel="Alasan pembatalan"
      reasonPlaceholder="mis. Salah pilih cabang / modal awal"
      confirmLabel="Batalkan shift"
      actionTone="danger"
      endpoint={`/api/admin/shifts/${shiftId}/cancel`}
      successMessage="Shift dibatalkan dan tidak dihitung di laporan."
    />
  );
}
