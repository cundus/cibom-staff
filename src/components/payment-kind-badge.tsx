import { Banknote, HandCoins, QrCode } from "lucide-react";
import { formatRupiah } from "@/lib/format";
import {
  cashPartOf,
  nonCashPartOf,
  PAYMENT_KIND_LABELS,
  paymentKind,
  type PaymentKind,
} from "@/lib/payment-method";

const ICONS = { CASH: Banknote, QRIS: QrCode, SPLIT: HandCoins } as const;

export function PaymentKindIcon({
  kind,
  className,
}: {
  kind: PaymentKind;
  className?: string;
}) {
  const Icon = ICONS[kind];
  return <Icon className={className} />;
}

/** Label singkat cara bayar: "Tunai", "QRIS", atau "Campur". */
export function paymentLabel(payment: Parameters<typeof paymentKind>[0]) {
  return PAYMENT_KIND_LABELS[paymentKind(payment)];
}

/**
 * Pembagian bayar campur, mis. "Tunai Rp30.000 · QRIS Rp20.000". Tidak
 * menampilkan apa pun untuk transaksi dengan satu cara bayar.
 */
export function SplitPaymentBreakdown({
  payment,
  className,
}: {
  payment: Parameters<typeof cashPartOf>[0] & {
    paymentMethodName?: string | null;
  };
  className?: string;
}) {
  if (paymentKind(payment) !== "SPLIT") return null;
  return (
    <span className={className}>
      Tunai {formatRupiah(cashPartOf(payment))} ·{" "}
      {payment.paymentMethodName ?? "QRIS"}{" "}
      {formatRupiah(nonCashPartOf(payment))}
    </span>
  );
}
