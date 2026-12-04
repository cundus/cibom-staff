import { NextResponse } from "next/server";
import {
  handleRouteError,
  readJson,
  validationError,
  withRouteErrors,
} from "@/lib/api";
import { requireApiAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/permissions";
import { productSchema } from "@/lib/validation";
import { createProduct } from "@/services/products";

export const POST = withRouteErrors(async function POST(request: Request) {
  const auth = await requireApiAnyPermission(["shift:operate", "master:manage"]);
  if (auth.error) return auth.error;
  const user = auth.user;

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
