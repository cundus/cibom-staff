import { NextResponse } from "next/server";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { products } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import {
  fieldErrorsFrom,
  isUuid,
  productUpdateSchema,
} from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Produk tidak ditemukan.", 404);
  const parsed = productUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa data produk.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const [existing] = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.id, id))
      .limit(1);

    if (!existing) return apiError("Produk tidak ditemukan.", 404);

    const [conflict] = await db
      .select({ id: products.id })
      .from(products)
      .where(
        and(
          eq(sql`lower(${products.name})`, parsed.data.name.toLowerCase()),
          ne(products.id, id),
        ),
      )
      .limit(1);

    if (conflict) {
      return apiError("Nama produk sudah dipakai.", 409, {
        name: "Nama produk sudah dipakai.",
      });
    }

    const [product] = await db
      .update(products)
      .set({
        name: parsed.data.name,
        category: parsed.data.category,
        sellPrice: parsed.data.sellPrice,
        isActive: parsed.data.isActive,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning({
        id: products.id,
        name: products.name,
        category: products.category,
        sellPrice: products.sellPrice,
        isActive: products.isActive,
      });

    return NextResponse.json({ product });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return apiError("Nama produk sudah dipakai.", 409, {
        name: "Nama produk sudah dipakai.",
      });
    }
    return databaseError(error);
  }
}
