import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getProductList } from "@/queries";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = {
  title: "Kelola produk",
};

export default async function ProductPage() {
  await requirePermission("master:manage");
  const products = await getProductList();
  return <ProductManager initialProducts={products} />;
}
