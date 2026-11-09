import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { branches, products, shiftStock, shifts } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import { openShiftSchema } from "@/lib/validation";
import { fieldErrorsFrom } from "@/lib/validation";

class ShiftError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export async function POST(request: Request) {
  const user = await getApiUser();
  if (!user) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (user.role !== "STAFF") {
    return apiError("Hanya akun staff yang dapat membuka shift.", 403);
  }

  const parsed = openShiftSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa kembali data buka shift.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const shiftId = await db.transaction(async (tx) => {
      const [active] = await tx
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.staffId, user.id), eq(shifts.status, "OPEN")))
        .limit(1);

      if (active) {
        throw new ShiftError(
          "Kamu masih punya shift yang berjalan. Tutup dulu sebelum membuka shift baru.",
          409,
        );
      }

      const [branch] = await tx
        .select({ id: branches.id })
        .from(branches)
        .where(
          and(eq(branches.id, parsed.data.branchId), eq(branches.isActive, true)),
        )
        .limit(1);

      if (!branch) {
        throw new ShiftError("Cabang tidak ditemukan atau sudah nonaktif.");
      }

      const uniqueIds = [...new Set(parsed.data.items.map((item) => item.productId))];
      if (uniqueIds.length !== parsed.data.items.length) {
        throw new ShiftError("Ada produk yang dipilih lebih dari sekali.");
      }

      const productRows = await tx
        .select({
          id: products.id,
          name: products.name,
          category: products.category,
        })
        .from(products)
        .where(
          and(inArray(products.id, uniqueIds), eq(products.isActive, true)),
        );

      if (productRows.length !== uniqueIds.length) {
        throw new ShiftError(
          "Beberapa produk tidak tersedia lagi. Muat ulang halaman lalu coba lagi.",
        );
      }

      const productById = new Map(
        productRows.map((product) => [product.id, product]),
      );

      const [shift] = await tx
        .insert(shifts)
        .values({
          staffId: user.id,
          branchId: parsed.data.branchId,
          openingCash: parsed.data.openingCash,
          status: "OPEN",
        })
        .returning({ id: shifts.id });

      await tx.insert(shiftStock).values(
        parsed.data.items.map((item, index) => {
          const product = productById.get(item.productId)!;
          return {
            shiftId: shift.id,
            productId: item.productId,
            productName: product.name,
            category: product.category,
            unitPrice: item.unitPrice,
            openingStock: item.openingStock,
            sortOrder: index,
          };
        }),
      );

      return shift.id;
    });

    return NextResponse.json({ shiftId }, { status: 201 });
  } catch (error) {
    if (error instanceof ShiftError) {
      return apiError(error.message, error.status);
    }
    if (isUniqueViolation(error)) {
      return apiError(
        "Kamu masih punya shift yang berjalan. Tutup dulu sebelum membuka shift baru.",
        409,
      );
    }
    return databaseError(error);
  }
}
