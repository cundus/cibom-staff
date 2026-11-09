import { NextResponse } from "next/server";
import { db } from "@/db";
import { products } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { productSchema } from "@/lib/validation";

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);

  try {
    const parsed = productSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Periksa data produk.",
          fields: parsed.error.issues.reduce<Record<string, string>>(
            (fields, issue) => {
              const key = issue.path.join(".") || "form";
              if (!fields[key]) fields[key] = issue.message;
              return fields;
            },
            {},
          ),
        },
        { status: 400 },
      );
    }

    const [product] = await db
      .insert(products)
      .values({
        name: parsed.data.name,
        category: parsed.data.category,
        sellPrice: parsed.data.sellPrice,
        createdById: user.id,
      })
      .returning({
        id: products.id,
        name: products.name,
        category: products.category,
        sellPrice: products.sellPrice,
      });

    return NextResponse.json({ product }, { status: 201 });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return apiError("Nama produk sudah ada. Pilih dari daftar saja.", 409);
    }
    return databaseError(error);
  }
}
