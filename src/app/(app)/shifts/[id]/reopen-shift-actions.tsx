"use client";

import { RotateCcw } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
import { formatRupiah } from "@/lib/format";

/**
 * Buka kembali shift tutup agar staff bisa memperbaiki uang/stok/transaksi
 * (R03). Hanya tampil untuk admin dan shift yang setorannya belum diverifikasi.
 */
export function ReopenShiftActions({
  shiftId,
  staffName,
  closingCash,
}: {
  shiftId: string;
  staffName: string;
  /** `null` bila shift ditutup sistem dan uangnya belum diisi. */
  closingCash: number | null;
}) {
  return (
    <ReversalAction
      triggerLabel="Buka kembali shift"
      triggerIcon={<RotateCcw className="size-3.5" />}
      title="Buka kembali shift"
      description={`Shift ${staffName} akan aktif lagi agar kas, stok, atau transaksi bisa dikoreksi.`}
      impact={[
        { label: "Kas saat ditutup", value: closingCash === null ? "Belum diisi" : formatRupiah(closingCash) },
        { label: "Status shift", value: "CLOSED → OPEN" },
      ]}
      warning="Kas tercatat dan hitung stok fisik akan dikosongkan. Staff wajib menutup shift lagi setelah koreksi selesai. Snapshot lama tetap tersimpan di audit log."
      reasonLabel="Alasan membuka kembali"
      reasonPlaceholder="mis. Uang fisik salah hitung Rp 100.000"
      confirmLabel="Buka kembali"
      endpoint={`/api/admin/shifts/${shiftId}/reopen`}
      successMessage="Shift dibuka kembali. Minta staff menghitung ulang kas & stok."
    />
  );
}
