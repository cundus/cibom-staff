import { PencilLine } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/format";
import {
  lastPaymentMethodChangeDirection,
  paymentKind,
  type PaymentKind,
} from "@/lib/payment-method";
import { cn } from "@/lib/utils";

/**
 * Penanda transaksi yang metodenya dikoreksi staff (H06). Tooltip berisi arah
 * perubahan (mis. Tunai → QRIS), alasan, dan waktu koreksi.
 */
export function PaymentMethodChangeBadge({
  originalPaymentMethod,
  paymentMethod,
  splitCashAmount,
  changedFrom,
  changedAt,
  reason,
  changeCount,
  className,
}: {
  originalPaymentMethod: "CASH" | "QRIS" | null | undefined;
  paymentMethod: "CASH" | "QRIS";
  splitCashAmount: number;
  changedFrom: PaymentKind | null | undefined;
  changedAt: string | null | undefined;
  reason?: string | null;
  changeCount?: number | null;
  className?: string;
}) {
  if (!originalPaymentMethod || !changedAt) return null;

  const direction = lastPaymentMethodChangeDirection({
    original: originalPaymentMethod,
    current: paymentKind({ paymentMethod, splitCashAmount }),
    changedFrom,
    changeCount: changeCount ?? 1,
  });
  const detail = [
    direction,
    reason?.trim(),
    formatDateTime(changedAt),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <span
      className={cn("inline-flex", className)}
      title={`Diubah staff: ${detail}`}
    >
      <Badge tone="warning" className="px-1.5 py-0.5 text-xs">
        <PencilLine className="size-2.5" />
        Diubah staff
        <span className="sr-only">: {detail}</span>
      </Badge>
    </span>
  );
}
