import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getPaymentMethodList } from "@/queries/payment-methods";
import { PaymentMethodManager } from "./payment-method-manager";

export const metadata: Metadata = {
  title: "Metode pembayaran",
};

export default async function PaymentMethodsPage() {
  await requirePermission("master:manage");
  const methods = await getPaymentMethodList();
  return <PaymentMethodManager initialMethods={methods} />;
}
