import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getProductList } from "@/queries";
import { listDoughs } from "@/queries/doughs";
import { listBusinessUnits } from "@/queries/business-units";
import { ProductManager } from "./product-manager";

export const metadata: Metadata = {
  title: "Kelola produk",
};

export default async function ProductPage() {
  await requirePermission("master:manage");
  const [products, businessUnits, doughs] = await Promise.all([
    getProductList(),
    listBusinessUnits(),
    listDoughs({ onlyActive: true }),
  ]);
  return (
    <ProductManager
      initialProducts={products}
      businessUnits={businessUnits}
      doughByProduct={Object.fromEntries(
        doughs.flatMap((dough) =>
          dough.products.map((product) => [product.id, dough.name]),
        ),
      )}
    />
  );
}
