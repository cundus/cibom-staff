"use client";

import { Ban } from "lucide-react";
import { ReversalAction } from "@/components/reversal-dialog";
import { formatRupiah } from "@/lib/format";

/**
 * Batalkan transaksi penjualan yang salah input (R02). Hanya admin, hanya saat
 * shift masih OPEN; stok dikembalikan dan transaksi ditandai VOID.
 */
export function VoidSaleActions({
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
      triggerLabel="Batalkan transaksi"
      triggerIcon={<Ban className="size-3.5" />}
      triggerVariant="danger"
      title="Batalkan transaksi"
      description={`${invoiceNumber} senilai ${formatRupiah(total)} akan ditandai VOID.`}
      impact={[
        { label: "Nominal transaksi", value: formatRupiah(total), tone: "danger" },
        { label: "Status", value: "COMPLETED → VOID" },
      ]}
      warning="Stok yang terjual akan dikembalikan, omzet dan kas shift langsung berkurang. Transaksi tetap tersimpan sebagai VOID dan tidak bisa dibatalkan dua kali. Shift harus masih berjalan."
      warningTone="danger"
      reasonLabel="Alasan pembatalan"
      reasonPlaceholder="mis. Salah pilih produk / jumlah"
      confirmLabel="Batalkan transaksi"
      actionTone="danger"
      endpoint={`/api/admin/transactions/${transactionId}/void`}
      successMessage="Transaksi dibatalkan dan stok dikembalikan."
    />
  );
}
