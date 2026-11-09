import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { getProductList } from "@/lib/queries";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = {
  title: "Kelola produk",
};

export default async function ProductPage() {
  await requireAdmin();
  const products = await getProductList();
  return <ProductManager initialProducts={products} />;
}
