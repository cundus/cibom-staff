import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getProductList } from "@/queries";
import { listBusinessUnits } from "@/queries/business-units";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = {
  title: "Kelola produk",
};

export default async function ProductPage() {
  await requirePermission("master:manage");
  const [products, businessUnits] = await Promise.all([
    getProductList(),
    listBusinessUnits(),
  ]);
  return (
    <ProductManager
      initialProducts={products}
      businessUnits={businessUnits}
    />
  );
}
