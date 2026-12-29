import { Scale, ShieldAlert, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/format";
import { CASH_TO_QRIS_ANOMALY_THRESHOLD } from "@/lib/payment-method";

type AllocationAnomalyBadgesProps = {
  isFallbackAllocation?: boolean | null;
  handoverUnconfirmed?: boolean | null;
  allocationStatus?: string | null;
  allocationHasDiscrepancy?: boolean | null;
  /** Jumlah transaksi CASH → QRIS di shift ini (H06). */
  cashToQrisChangeCount?: number | null;
  className?: string;
};

/**
 * Penanda anomali shift yang dipakai bersama di dashboard admin, riwayat shift,
 * dan detail shift (H04):
 * - merah "Tanpa Alokasi Admin" untuk shift fallback darurat;
 * - kuning "Belum dicek dapur" bila shift dibuka sebelum jumlahnya disetujui;
 * - kuning "Selisih Terima" selama alokasi masih DISCREPANCY;
 * - kuning "Selisih Disesuaikan" bila selisih sudah diselesaikan admin.
 */
export function AllocationAnomalyBadges({
  isFallbackAllocation,
  handoverUnconfirmed,
  allocationStatus,
  allocationHasDiscrepancy,
  cashToQrisChangeCount,
  className,
}: AllocationAnomalyBadgesProps) {
  const showDiscrepancy = allocationStatus === "DISCREPANCY";
  const showResolvedDiscrepancy =
    allocationStatus === "RESOLVED" && Boolean(allocationHasDiscrepancy);
  const showPaymentChangeAnomaly =
    (cashToQrisChangeCount ?? 0) > CASH_TO_QRIS_ANOMALY_THRESHOLD;

  if (
    !isFallbackAllocation &&
    !handoverUnconfirmed &&
    !showDiscrepancy &&
    !showResolvedDiscrepancy &&
    !showPaymentChangeAnomaly
  ) {
    return null;
  }

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1", className)}>
      {isFallbackAllocation ? (
        <Badge tone="danger" className="px-1.5 py-0.5 text-xs">
          <ShieldAlert className="size-2.5" />
          Tanpa Alokasi Admin
        </Badge>
      ) : null}
      {handoverUnconfirmed ? (
        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
          <TriangleAlert className="size-2.5" />
          Belum dicek dapur
        </Badge>
      ) : null}
      {showDiscrepancy ? (
        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
          <Scale className="size-2.5" />
          Selisih Terima
        </Badge>
      ) : null}
      {showResolvedDiscrepancy ? (
        <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
          <Scale className="size-2.5" />
          Selisih Disesuaikan
        </Badge>
      ) : null}
      {showPaymentChangeAnomaly ? (
        <Badge tone="danger" className="px-1.5 py-0.5 text-xs">
          <TriangleAlert className="size-2.5" />
          {cashToQrisChangeCount}× tunai dikurangi
        </Badge>
      ) : null}
    </span>
  );
}
