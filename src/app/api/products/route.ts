import { NextResponse } from "next/server";
import { z } from "zod";
import {
  apiError,
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiUser } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { productSchema } from "@/lib/validation";
import { getBranchBusinessUnit } from "@/queries/branches";
import { getBusinessUnitById } from "@/queries/business-units";
import { listActiveProducts } from "@/queries/products";
import { refreshMasterData } from "@/queries/master-cache";
import { createProduct } from "@/services/products";

/** Tambah master langsung hanya untuk Admin/Owner; staff memakai pengajuan (H08). */
const MASTER_ONLY_MESSAGE =
  "Hanya Admin/Owner yang bisa menambah master langsung. Gunakan fitur Ajukan ke Admin.";

const uuidSchema = z.uuid("ID tidak valid");

/**
 * Daftar produk aktif yang kompatibel dengan cabang/unit usaha. Dipakai form
 * alokasi, buka shift, dan restock agar isolasi produk konsisten di klien.
 */
export const GET = withRouteErrors(async function GET(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;

  const url = new URL(request.url);
  const branchId = url.searchParams.get("branchId")?.trim() || null;
  const businessUnitId =
    url.searchParams.get("businessUnitId")?.trim() || null;

  let resolvedBusinessUnitId = businessUnitId ?? undefined;
  if (branchId) {
    const parsed = uuidSchema.safeParse(branchId);
    if (!parsed.success) {
      return apiError("ID cabang tidak valid.", 400);
    }
    const branch = await getBranchBusinessUnit(parsed.data);
    if (!branch) {
      return apiError("Cabang tidak ditemukan.", 404);
    }
    resolvedBusinessUnitId = branch.businessUnitId;
  } else if (businessUnitId) {
    const parsed = uuidSchema.safeParse(businessUnitId);
    if (!parsed.success) {
      return apiError("ID unit usaha tidak valid.", 400);
    }
    const unit = await getBusinessUnitById(parsed.data);
    if (!unit) {
      return apiError("Unit usaha tidak ditemukan.", 404);
    }
  }

  const products = await listActiveProducts({
    businessUnitId: resolvedBusinessUnitId,
  });
  return NextResponse.json({ products });
});

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiUser();
  if (auth.error) return auth.error;
  const user = auth.user;

  if (!hasPermission(user.role, "master:manage", user.permissions)) {
    return apiError(MASTER_ONLY_MESSAGE, 403);
  }

  const parsed = productSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data produk.");

  // Hanya pemegang `product_hpp:edit` yang boleh menentukan HPP. Role lain
  // dipaksa 0 agar modal tidak bocor lewat API.
  const canEditHpp = hasPermission(
    user.role,
    "product_hpp:edit",
    user.permissions,
  );
  const canViewHpp = hasPermission(
    user.role,
    "product_hpp:view",
    user.permissions,
  );
  const input = canEditHpp ? parsed.data : { ...parsed.data, hpp: 0 };

  try {
    const product = await createProduct(input, user.id);
    refreshMasterData();
    if (!canViewHpp) {
      const { id, name, category, sellPrice } = product;
      return NextResponse.json(
        { product: { id, name, category, sellPrice } },
        { status: 201 },
      );
    }
    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    return handleRouteError(error);
  }
});
