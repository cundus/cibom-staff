import { eq, inArray } from "drizzle-orm";
import { type DbExecutor } from "@/db";
import { businessUnits, products } from "@/db/schema";
import {
  findIncompatibleProductsForBusinessUnit,
  type BusinessUnitProductRef,
} from "@/lib/business-units";
import { ServiceError } from "./errors";

/**
 * Penjaga server-side isolasi produk (M03). Wajib dipanggil pada alur alokasi,
 * buka shift, dan restock agar aturan tidak bisa dibypass lewat API.
 *
 * `branchBusinessUnitId` boleh kosong untuk alokasi Pintu 2 yang cabangnya
 * belum ditentukan; validasi unit dilakukan saat shift benar-benar dibuka.
 */
export function assertProductsAllowedForBusinessUnit(
  products: BusinessUnitProductRef[],
  branchBusinessUnitId: string | null | undefined,
  branchBusinessUnitName?: string | null,
) {
  if (!branchBusinessUnitId) return;

  const incompatible = findIncompatibleProductsForBusinessUnit(
    products,
    branchBusinessUnitId,
  );
  if (incompatible.length === 0) return;

  const unitLabel = branchBusinessUnitName
    ? `unit usaha ${branchBusinessUnitName}`
    : "unit usaha cabang ini";
  const names = incompatible
    .map(
      (product) =>
        `${product.productName} (${product.businessUnitName ?? "tanpa unit usaha"})`,
    )
    .join(", ");

  throw new ServiceError(
    `Produk berikut tidak boleh dipakai di ${unitLabel}: ${names}. Pilih produk yang sesuai unit usaha cabang.`,
    400,
    { items: "Pilih produk yang sesuai unit usaha cabang" },
  );
}

/**
 * Versi async untuk item yang sudah tersimpan sebagai snapshot (mis. saat
 * admin memindahkan cabang alokasi tanpa mengganti daftar produk). Unit usaha
 * dibaca ulang dari master produk.
 */
export async function assertStoredProductsAllowedForBusinessUnit(
  executor: DbExecutor,
  items: { productId: string; productName?: string }[],
  branchBusinessUnitId: string | null | undefined,
  branchBusinessUnitName?: string | null,
) {
  if (!branchBusinessUnitId || items.length === 0) return;

  const rows = await executor
    .select({
      id: products.id,
      name: products.name,
      businessUnitId: products.businessUnitId,
      businessUnitName: businessUnits.name,
    })
    .from(products)
    .leftJoin(businessUnits, eq(businessUnits.id, products.businessUnitId))
    .where(
      inArray(
        products.id,
        items.map((item) => item.productId),
      ),
    );

  const nameById = new Map(
    items.map((item) => [item.productId, item.productName]),
  );
  assertProductsAllowedForBusinessUnit(
    rows.map((product) => ({
      productId: product.id,
      productName: nameById.get(product.id) ?? product.name,
      businessUnitId: product.businessUnitId,
      businessUnitName: product.businessUnitName,
    })),
    branchBusinessUnitId,
    branchBusinessUnitName,
  );
}
