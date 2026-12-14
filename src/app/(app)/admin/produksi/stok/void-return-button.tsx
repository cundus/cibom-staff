"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { ReversalDialog } from "@/components/reversal-dialog";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

/** Batalkan retur yang salah masuk selama stoknya belum dikirim ke cabang. */
export function VoidReturnButton({
  batchId,
  batchCode,
  productName,
  branchName,
  qty,
}: {
  batchId: string;
  batchCode: string;
  productName: string;
  branchName: string | null;
  qty: number;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="secondary"
        className="text-berry hover:bg-berry-soft"
        onClick={() => setOpen(true)}
      >
        <Trash2 className="size-4" />
        Batalkan
      </Button>
      <ReversalDialog
        open={open}
        onClose={() => setOpen(false)}
        title="Batalkan stok retur"
        description={`${batchCode} — ${productName}`}
        impact={[
          { label: "Cabang asal", value: branchName ?? "—" },
          {
            label: "Keluar dari stok dapur",
            value: `${formatNumber(qty)} pcs`,
            tone: "danger",
          },
        ]}
        warning="Pastikan barang retur ini memang tidak ada di dapur. Pembatalan tercatat di audit log."
        warningTone="danger"
        reasonLabel="Alasan pembatalan retur"
        reasonPlaceholder="mis. Jumlah retur salah dihitung saat tutup shift"
        confirmLabel="Batalkan retur"
        actionTone="danger"
        endpoint={`/api/production/batches/${batchId}/void`}
        method="POST"
        successMessage="Stok retur berhasil dibatalkan."
      />
    </>
  );
}
