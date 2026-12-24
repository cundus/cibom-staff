import { revalidateTag, unstable_cache } from "next/cache";
import {
  getAllBranchOptions,
  getBranchOptions as readBranchOptions,
} from "./branches";
import { listActiveBusinessUnits as readBusinessUnits } from "./business-units";
import { getActiveExpenseCategoryOptions as readExpenseCategories } from "./expenses";
import { getActivePaymentMethods as readPaymentMethods } from "./payment-methods";
import { listActiveProducts } from "./products";
import { getStaffOptions } from "./users";

/**
 * Data master untuk pilihan form dan filter, di-cache lintas request supaya
 * layar kasir dan laporan tidak membacanya dari database setiap kali tampil.
 *
 * Hanya untuk halaman. Service tetap membaca database langsung, jadi harga dan
 * metode bayar selalu divalidasi dengan data terbaru. Setiap route yang
 * mengubah data ini WAJIB memanggil {@link refreshMasterData}.
 */
const TAG = "master-data";

/** Batas aman untuk perubahan dari luar aplikasi (skrip atau SQL manual). */
const REVALIDATE_SECONDS = 300;

function cached<Args extends unknown[], Result>(
  key: string,
  read: (...args: Args) => Promise<Result>,
) {
  const readCached = unstable_cache(read, ["master-data", key], {
    tags: [TAG],
    revalidate: REVALIDATE_SECONDS,
  });
  // Di luar server Next (skrip, test) tidak ada penyimpanan cache.
  return (...args: Args) =>
    process.env.NEXT_RUNTIME ? readCached(...args) : read(...args);
}

/** Buang cache master; permintaan berikutnya langsung membaca data terbaru. */
export function refreshMasterData() {
  revalidateTag(TAG, { expire: 0 });
}

export const getCachedExpenseCategories = cached(
  "expense-categories",
  readExpenseCategories,
);
export const getCachedPaymentMethods = cached(
  "payment-methods",
  readPaymentMethods,
);
export const getCachedBusinessUnits = cached(
  "business-units",
  readBusinessUnits,
);
export const getCachedBranchOptions = cached(
  "branch-options",
  readBranchOptions,
);
export const getCachedAllBranchOptions = cached(
  "all-branch-options",
  getAllBranchOptions,
);
export const getCachedStaffOptions = cached("staff-options", getStaffOptions);
export const getCachedProductOptions = cached(
  "product-options",
  (businessUnitId?: string) => listActiveProducts({ businessUnitId }),
);

/** Pilihan cabang, staff, dan unit usaha untuk filter halaman laporan. */
export async function getCachedReportFilterOptions() {
  const [branchOptions, staffOptions, businessUnitOptions] = await Promise.all([
    getCachedAllBranchOptions(),
    getCachedStaffOptions(),
    getCachedBusinessUnits(),
  ]);
  return { branchOptions, staffOptions, businessUnitOptions };
}
