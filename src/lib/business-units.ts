/**
 * Aturan isolasi katalog produk per unit usaha (M03).
 *
 * Produk dengan `businessUnitId === null` adalah produk bersama yang boleh
 * dijual di semua unit usaha. Produk milik unit tertentu hanya boleh dipakai
 * oleh cabang/shift pada unit usaha yang sama.
 */
export function isProductAllowedForBusinessUnit(
  productBusinessUnitId: string | null,
  branchBusinessUnitId: string,
): boolean {
  return (
    productBusinessUnitId === null ||
    productBusinessUnitId === branchBusinessUnitId
  );
}

export type BusinessUnitProductRef = {
  productId: string;
  productName: string;
  businessUnitId: string | null;
  businessUnitName?: string | null;
};

/**
 * Saring produk yang tidak kompatibel dengan unit usaha cabang. Dipakai UI
 * untuk membersihkan baris pilihan saat admin/staff berganti cabang.
 */
export function findIncompatibleProductsForBusinessUnit(
  products: BusinessUnitProductRef[],
  branchBusinessUnitId: string,
): BusinessUnitProductRef[] {
  return products.filter(
    (product) =>
      !isProductAllowedForBusinessUnit(
        product.businessUnitId,
        branchBusinessUnitId,
      ),
  );
}

/** Produk yang boleh dipilih untuk unit usaha tertentu (termasuk produk bersama). */
export function filterProductsForBusinessUnit<T extends { businessUnitId: string | null }>(
  products: T[],
  branchBusinessUnitId: string | null | undefined,
): T[] {
  if (!branchBusinessUnitId) return products;
  return products.filter((product) =>
    isProductAllowedForBusinessUnit(product.businessUnitId, branchBusinessUnitId),
  );
}
