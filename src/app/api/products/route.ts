import { NextResponse } from "next/server";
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
import { createProduct } from "@/services/products";

/** Tambah master langsung hanya untuk Admin/Owner; staff memakai pengajuan (H08). */
const MASTER_ONLY_MESSAGE =
  "Hanya Admin/Owner yang bisa menambah master langsung. Gunakan fitur Ajukan ke Admin.";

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
