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
        { label: "Barang", value: "Kembali ke stok dapur" },
      ]}
      warning="Hanya bisa jika belum ada transaksi atau pengeluaran. Barangnya kembali ke stok dapur. Kalau staff jadi jualan, barangnya dicatat ulang di Buka shift."
      warningTone="danger"
      reasonLabel="Alasan pembatalan"
      reasonPlaceholder="mis. Salah pilih cabang"
      confirmLabel="Batalkan shift"
      actionTone="danger"
      endpoint={`/api/admin/shifts/${shiftId}/cancel`}
      successMessage="Shift dibatalkan. Barangnya kembali ke stok dapur."
    />
  );
}
