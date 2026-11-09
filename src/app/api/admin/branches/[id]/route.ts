import { NextResponse } from "next/server";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { branches, shifts } from "@/db/schema";
import {
  apiError,
  databaseError,
  isUniqueViolation,
  readJson,
} from "@/lib/api";
import { getApiUser } from "@/lib/auth";
import {
  branchUpdateSchema,
  fieldErrorsFrom,
  isUuid,
} from "@/lib/validation";

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const admin = await getApiUser();
  if (!admin) return apiError("Sesi berakhir. Silakan masuk kembali.", 401);
  if (admin.role !== "ADMIN") return apiError("Akses admin diperlukan.", 403);

  const { id } = await context.params;
  if (!isUuid(id)) return apiError("Cabang tidak ditemukan.", 404);
  const parsed = branchUpdateSchema.safeParse(await readJson(request));
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Periksa data cabang.",
        fields: fieldErrorsFrom(parsed.error),
      },
      { status: 400 },
    );
  }

  try {
    const [existing] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.id, id))
      .limit(1);

    if (!existing) return apiError("Cabang tidak ditemukan.", 404);

    if (!parsed.data.isActive) {
      const [openShift] = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(eq(shifts.branchId, id), eq(shifts.status, "OPEN")))
        .limit(1);

      if (openShift) {
        return apiError(
          "Cabang masih dipakai pada shift berjalan. Tutup shift dulu sebelum menonaktifkan cabang.",
          409,
        );
      }
    }

    const [conflict] = await db
      .select({ id: branches.id })
      .from(branches)
      .where(
        and(
          eq(sql`lower(${branches.name})`, parsed.data.name.toLowerCase()),
          ne(branches.id, id),
        ),
      )
      .limit(1);

    if (conflict) {
      return apiError("Nama cabang sudah dipakai.", 409, {
        name: "Nama cabang sudah dipakai.",
      });
    }

    const [branch] = await db
      .update(branches)
      .set({
        name: parsed.data.name,
        address: parsed.data.address || null,
        isActive: parsed.data.isActive,
        updatedAt: new Date(),
      })
      .where(eq(branches.id, id))
      .returning({
        id: branches.id,
        name: branches.name,
        address: branches.address,
        isActive: branches.isActive,
      });

    return NextResponse.json({ branch });
  } catch (error) {
    if (isUniqueViolation(error)) {
      return apiError("Nama cabang sudah dipakai.", 409, {
        name: "Nama cabang sudah dipakai.",
      });
    }
    return databaseError(error);
  }
}
