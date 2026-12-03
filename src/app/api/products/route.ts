import { NextResponse } from "next/server";
import { apiError, handleRouteError, readJson, validationError, withRouteErrors } from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { productSchema } from "@/lib/validation";
import { createProduct } from "@/services/products";

export const POST = withRouteErrors(async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  const parsed = productSchema.safeParse(await readJson(request));
  if (!parsed.success) return validationError(parsed.error, "Periksa data produk.");

  // Staff tidak berhak menentukan HPP; paksa 0 agar tidak bisa membocorkan modal.
  const input = user.role === "ADMIN" ? parsed.data : { ...parsed.data, hpp: 0 };

  try {
    const product = await createProduct(input, user.id);
    if (user.role !== "ADMIN") {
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
